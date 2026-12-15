/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { kubeEventApiInjectable } from "@freelensapp/kube-api-specifics";
import { getInjectable } from "@ogre-tools/injectable";
import { hasWarnings, isWithinTimeRange } from "../../common/ask-ai-request";
import { aiContextSourceInjectionToken } from "../context-source";
import { formatEvents } from "./format-events";

import type { EventLike } from "./format-events";

const eventsAiContextSourceInjectable = getInjectable({
  id: "events-ai-context-source",
  instantiate: (di) => ({
    id: "events",
    label: "Kubernetes events",
    description: "Events in the selected time range: for a resource, its own; otherwise warnings only.",
    orderNumber: 20,
    isAvailableFor: (target) => target.type !== "yaml",
    // Asked from a warning, the events are what the question is about.
    isEnabledByDefaultFor: (target) => target.type === "events" || hasWarnings(target),
    collect: async (target, _signal, { timeRange }) => {
      const api = di.inject(kubeEventApiInjectable);
      const inRange = (events: EventLike[]) =>
        events.filter((event) =>
          isWithinTimeRange(
            event.lastTimestamp ?? event.eventTime ?? event.firstTimestamp ?? event.metadata?.creationTimestamp,
            timeRange.seconds,
          ),
        );

      if (target.type === "resource" || target.type === "logs") {
        const ref = target.type === "resource" ? target.resource : target.pod;
        const selector = [`involvedObject.kind=${ref.kind}`, `involvedObject.name=${ref.name}`];
        const events = (await api.list({ namespace: ref.namespace ?? "" }, { fieldSelector: selector })) ?? [];

        return {
          title: `Events of ${ref.kind} ${ref.name}`,
          body:
            formatEvents(inRange(events as EventLike[])) ||
            `No events for this object in the ${timeRange.label.toLowerCase()}.`,
        };
      }

      const namespace = target.type === "events" ? target.namespace : undefined;
      const events = (await api.list({ namespace: namespace ?? "" }, { fieldSelector: "type=Warning" })) ?? [];

      return {
        title: namespace ? `Warning events in namespace ${namespace}` : "Warning events in the cluster",
        body:
          formatEvents(inRange(events as EventLike[])) || `No warning events in the ${timeRange.label.toLowerCase()}.`,
      };
    },
  }),
  injectionToken: aiContextSourceInjectionToken,
});

export default eventsAiContextSourceInjectable;
