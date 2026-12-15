/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import aiKubeReaderInjectable from "./ai-kube-reader.injectable";
import { investigate } from "./investigation";

import type { AiTimeRange, AskAiTarget } from "../common/ask-ai-request";
import type { Investigation } from "./investigation";

export type Investigate = (target: AskAiTarget, timeRange: AiTimeRange) => Promise<Investigation | undefined>;

const lifetimeMs = 30_000;

/**
 * One investigation per target and time range, shared by the context sources
 * of a question for a short time.
 */
const investigateInjectable = getInjectable({
  id: "ai-investigate",
  instantiate: (di): Investigate => {
    const reader = di.inject(aiKubeReaderInjectable);
    const cache = new Map<string, { at: number; result: Promise<Investigation | undefined> }>();

    return (target, timeRange) => {
      const key = `${timeRange.id}|${target.type}|${JSON.stringify(target.type === "logs" ? target.pod : target.type === "resource" ? target.resource : {})}`;
      const now = Date.now();
      const cached = cache.get(key);

      if (cached && now - cached.at < lifetimeMs) {
        return cached.result;
      }

      const result = investigate(reader, target, timeRange);

      cache.set(key, { at: now, result });
      result.catch(() => cache.delete(key));

      return result;
    };
  },
});

export default investigateInjectable;
