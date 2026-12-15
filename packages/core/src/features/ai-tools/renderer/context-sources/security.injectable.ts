/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { formatSecurityReports, toSecurityReport, trivyGroup } from "../../../security-reports/common/security-model";
import aiKubeReaderInjectable from "../ai-kube-reader.injectable";
import { aiContextSourceInjectionToken } from "../context-source";
import investigateInjectable from "../investigate.injectable";
import { isInvestigable } from "../investigation";

import type { ReportObject, SecurityReport } from "../../../security-reports/common/security-model";

const reportPlurals = ["vulnerabilityreports", "configauditreports", "exposedsecretreports"];

/**
 * Trivy Operator's reports for the resource's workload, its ReplicaSets and
 * pods. Exposed-secret findings name the rule and file, never the secret.
 */
const securityAiContextSourceInjectable = getInjectable({
  id: "security-ai-context-source",
  instantiate: (di) => ({
    id: "security",
    label: "Security reports",
    description:
      "Trivy Operator's vulnerability, configuration audit and exposed-secret findings for this workload (secret values are never included).",
    orderNumber: 60,
    isAvailableFor: isInvestigable,
    isEnabledByDefaultFor: () => false,
    collect: async (target, _signal, { timeRange }) => {
      const investigation = await di.inject(investigateInjectable)(target, timeRange);

      if (!investigation) {
        return undefined;
      }

      const reader = di.inject(aiKubeReaderInjectable);
      const names = new Set(
        [
          investigation.ref.name,
          investigation.workload?.metadata?.name,
          ...investigation.pods.flatMap((pod) => [
            pod.metadata?.name,
            ...(pod.metadata?.ownerReferences ?? []).map((owner: { name?: string }) => owner.name),
          ]),
        ].filter(Boolean) as string[],
      );
      const lists = await Promise.all(
        reportPlurals.map((plural) =>
          reader.list<ReportObject>(
            `/apis/${trivyGroup}/v1alpha1/namespaces/${encodeURIComponent(investigation.namespace)}/${plural}`,
            { limit: 500 },
          ),
        ),
      );
      const reports = lists
        .flat()
        .filter((object) => names.has(object.metadata?.labels?.["trivy-operator.resource.name"] ?? ""))
        .map((object) => toSecurityReport({ ...object, apiVersion: object.apiVersion ?? `${trivyGroup}/v1alpha1` }))
        .filter((report): report is SecurityReport => Boolean(report));

      return {
        title: "Security reports (Trivy Operator)",
        body: reports.length
          ? formatSecurityReports(reports)
          : "No Trivy Operator reports found for this workload (Trivy Operator may not be installed).",
      };
    },
  }),
  injectionToken: aiContextSourceInjectionToken,
});

export default securityAiContextSourceInjectable;
