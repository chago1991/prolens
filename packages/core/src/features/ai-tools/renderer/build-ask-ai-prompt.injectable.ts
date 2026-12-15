/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import hostedClusterInjectable from "../../../renderer/cluster-frame-context/hosted-cluster.injectable";
import { buildAiPrompt, defaultAiTimeRange } from "../common/ask-ai-request";
import { aiContextSourceInjectionToken } from "./context-source";

import type { AiPromptSection, AiTimeRange, AskAiTarget } from "../common/ask-ai-request";
import type { AiContextSource } from "./context-source";

export interface BuildAskAiPromptArgs {
  target: AskAiTarget;
  question: string;
  /** Ids of the context sources the user left ticked. */
  sourceIds: string[];
  signal: AbortSignal;
  timeRange?: AiTimeRange;
}

const cacheLifetimeMs = 30_000;

export type BuildAskAiPrompt = (args: BuildAskAiPromptArgs) => Promise<string>;

export const availableContextSources = (sources: AiContextSource[], target: AskAiTarget) =>
  sources.filter((source) => source.isAvailableFor(target)).sort((left, right) => left.orderNumber - right.orderNumber);

const buildAskAiPromptInjectable = getInjectable({
  id: "build-ask-ai-prompt",
  instantiate: (di): BuildAskAiPrompt => {
    const sources = di.injectMany(aiContextSourceInjectionToken);
    // A preview followed by "Ask" collects the same context twice; reuse it.
    const cache = new Map<string, { at: number; section: Promise<AiPromptSection | undefined> }>();

    return async ({ target, question, sourceIds, signal, timeRange = defaultAiTimeRange }) => {
      const cluster = di.inject(hostedClusterInjectable);
      const selected = availableContextSources(sources, target).filter((source) => sourceIds.includes(source.id));
      const now = Date.now();

      for (const [key, entry] of cache) {
        if (now - entry.at > cacheLifetimeMs) {
          cache.delete(key);
        }
      }

      const sections = await Promise.all(
        selected.map(async (source): Promise<AiPromptSection | undefined> => {
          const key = `${cluster?.id ?? ""}|${source.id}|${timeRange.id}|${JSON.stringify(target).slice(0, 2000)}`;
          let entry = cache.get(key);

          if (!entry) {
            entry = { at: now, section: source.collect(target, signal, { timeRange }) };
            cache.set(key, entry);
          }

          try {
            return await entry.section;
          } catch (error) {
            cache.delete(key);

            return { title: source.label, body: `(ProLens could not collect this: ${String(error)})` };
          }
        }),
      );

      return buildAiPrompt({
        question,
        clusterName: cluster?.name.get(),
        contextName: cluster?.contextName.get(),
        target,
        timeRange,
        sections: sections.filter((section): section is AiPromptSection => Boolean(section)),
      });
    };
  },
});

export default buildAskAiPromptInjectable;
