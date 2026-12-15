/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { formatRolloutHistory } from "../../common/troubleshooting";
import aiKubeReaderInjectable from "../ai-kube-reader.injectable";
import { aiContextSourceInjectionToken } from "../context-source";
import investigateInjectable from "../investigate.injectable";
import { isInvestigable } from "../investigation";

type Json = Record<string, any>;

const ownedBy = (owner: Json) => (object: Json) =>
  (object.metadata?.ownerReferences ?? []).some((reference: Json) => reference.uid === owner.metadata?.uid);

/**
 * The recent revisions of the workload behind the resource, so a failure can
 * be matched with the rollout that started it.
 */
const rolloutHistoryAiContextSourceInjectable = getInjectable({
  id: "rollout-history-ai-context-source",
  instantiate: (di) => ({
    id: "rollout-history",
    label: "Rollout history",
    description:
      "Recent revisions of the owning Deployment, StatefulSet, DaemonSet or Argo Rollout: when, and which images changed.",
    orderNumber: 40,
    isAvailableFor: isInvestigable,
    isEnabledByDefaultFor: isInvestigable,
    collect: async (target, _signal, { timeRange }) => {
      const investigation = await di.inject(investigateInjectable)(target, timeRange);
      const workload = investigation?.workload;

      if (!investigation || !workload) {
        return undefined;
      }

      const reader = di.inject(aiKubeReaderInjectable);
      const ns = encodeURIComponent(investigation.namespace);
      const revisions =
        workload.kind === "Deployment" || workload.kind === "Rollout"
          ? await reader.list(`/apis/apps/v1/namespaces/${ns}/replicasets`, { limit: 500 })
          : workload.kind === "StatefulSet" || workload.kind === "DaemonSet"
            ? await reader.list(`/apis/apps/v1/namespaces/${ns}/controllerrevisions`, { limit: 500 })
            : [];
      const owned = revisions.filter(ownedBy(workload));
      const status = workload.status ?? {};
      const conditions = (status.conditions ?? [])
        .map(
          (condition: Json) => `${condition.type}=${condition.status}${condition.reason ? ` ${condition.reason}` : ""}`,
        )
        .join(", ");

      return {
        title: `Rollout history of ${workload.kind} ${workload.metadata?.name}`,
        body: [
          `generation ${workload.metadata?.generation ?? "?"}, observed ${status.observedGeneration ?? "?"}; replicas ${status.readyReplicas ?? status.numberReady ?? 0}/${workload.spec?.replicas ?? status.desiredNumberScheduled ?? "?"} ready, ${status.updatedReplicas ?? status.updatedNumberScheduled ?? "?"} updated`,
          conditions ? `conditions: ${conditions}` : undefined,
          formatRolloutHistory(owned) || "No revisions found.",
        ]
          .filter(Boolean)
          .join("\n"),
      };
    },
  }),
  injectionToken: aiContextSourceInjectionToken,
});

export default rolloutHistoryAiContextSourceInjectable;
