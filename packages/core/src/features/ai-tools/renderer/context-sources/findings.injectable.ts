/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { formatFindings } from "../../common/troubleshooting";
import { aiContextSourceInjectionToken } from "../context-source";
import investigateInjectable from "../investigate.injectable";
import { formatDependencies, isInvestigable } from "../investigation";
import { formatEvents } from "./format-events";

/**
 * Correlates the resource with what it depends on: its pods, owner workload,
 * Services and their endpoints, volumes, autoscalers, nodes and CloudNativePG
 * clusters, with their events in the time range; and runs ProLens'
 * troubleshooting heuristics over them.
 */
const findingsAiContextSourceInjectable = getInjectable({
  id: "findings-ai-context-source",
  instantiate: (di) => ({
    id: "findings",
    label: "Dependencies and automated findings",
    description:
      "Pods, owner, Services, volumes, autoscalers, nodes and CloudNativePG state with their events, plus ProLens' read-only diagnosis. Secret contents are never read.",
    orderNumber: 7,
    isAvailableFor: isInvestigable,
    isEnabledByDefaultFor: isInvestigable,
    collect: async (target, _signal, { timeRange }) => {
      const investigation = await di.inject(investigateInjectable)(target, timeRange);

      if (!investigation) {
        return undefined;
      }

      return {
        title: "Dependencies and automated findings",
        body: [
          "Automated findings (hypotheses, most likely first):",
          formatFindings(investigation.findings),
          "",
          "Dependencies:",
          formatDependencies(investigation),
          "",
          `Related events (${timeRange.label.toLowerCase()}, newest first):`,
          formatEvents(investigation.events) || "none",
        ].join("\n"),
      };
    },
  }),
  injectionToken: aiContextSourceInjectionToken,
});

export default findingsAiContextSourceInjectable;
