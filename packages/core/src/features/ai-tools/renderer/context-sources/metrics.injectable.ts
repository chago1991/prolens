/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import requestMetricsInjectable from "../../../../common/k8s-api/endpoints/metrics.api/request-metrics.injectable";
import { summarizeSeries } from "../../common/troubleshooting";
import aiKubeReaderInjectable from "../ai-kube-reader.injectable";
import { aiContextSourceInjectionToken } from "../context-source";
import investigateInjectable from "../investigate.injectable";
import { isInvestigable } from "../investigation";

import type { MetricData } from "../../../../common/k8s-api/endpoints/metrics.api";

type Json = Record<string, any>;

const metricKeys = ["cpuUsage", "cpuRequests", "cpuLimits", "memoryUsage", "memoryRequests", "memoryLimits"] as const;

const mib = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(0)}Mi`;
const cores = (value: number) => (value < 1 ? `${(value * 1000).toFixed(0)}m` : value.toFixed(2));

const formatUnit = (key: string, value: number) => (key.startsWith("cpu") ? cores(value) : mib(value));

/** One line per metric and pod: min / avg / max / last over the time range. */
export const formatPrometheusMetrics = (data: Partial<Record<string, MetricData>>, limit = 10) => {
  const lines: string[] = [];

  for (const key of metricKeys) {
    for (const result of (data[key]?.data?.result ?? []).slice(0, limit)) {
      const summary = summarizeSeries(result.values ?? []);

      if (!summary) {
        continue;
      }

      const subject = [result.metric.pod, result.metric.container].filter(Boolean).join("/") || "all";

      lines.push(
        key.endsWith("Usage")
          ? `${key} ${subject}: min ${formatUnit(key, summary.min)}, avg ${formatUnit(key, summary.avg)}, max ${formatUnit(key, summary.max)}, last ${formatUnit(key, summary.last)}`
          : `${key} ${subject}: ${formatUnit(key, summary.last)}`,
      );
    }
  }

  return lines.join("\n");
};

/** The current usage from metrics-server, when Prometheus has nothing. */
const formatMetricsServer = (podMetrics: Json[]) =>
  podMetrics
    .flatMap((pod) =>
      (pod.containers ?? []).map(
        (container: Json) =>
          `${pod.metadata?.name}/${container.name}: cpu ${container.usage?.cpu ?? "?"}, memory ${container.usage?.memory ?? "?"} (at ${pod.timestamp ?? "?"})`,
      ),
    )
    .join("\n");

const metricsAiContextSourceInjectable = getInjectable({
  id: "metrics-ai-context-source",
  instantiate: (di) => ({
    id: "metrics",
    label: "Metrics",
    description:
      "CPU and memory of the pods over the time range from the cluster's Prometheus, against requests and limits; current usage from metrics-server otherwise.",
    orderNumber: 50,
    isAvailableFor: isInvestigable,
    isEnabledByDefaultFor: isInvestigable,
    collect: async (target, _signal, { timeRange }) => {
      const investigation = await di.inject(investigateInjectable)(target, timeRange);

      if (!investigation?.pods.length) {
        return undefined;
      }

      const pods = investigation.pods.slice(0, 10);
      const namespace = investigation.namespace;
      const podNames = pods.map((pod) => pod.metadata?.name).join("|");
      let body = "";

      try {
        const requestMetrics = di.inject(requestMetricsInjectable);
        const opts = { category: "pods", pods: podNames, namespace, selector: "pod, container" };
        const query: Record<(typeof metricKeys)[number], Partial<Record<string, string>>> = {
          cpuUsage: opts,
          cpuRequests: opts,
          cpuLimits: opts,
          memoryUsage: opts,
          memoryRequests: opts,
          memoryLimits: opts,
        };
        const data = await requestMetrics(query, { range: timeRange.seconds, namespace });

        body = formatPrometheusMetrics(data);
      } catch {
        // No Prometheus configured for this cluster; fall back to metrics-server.
      }

      if (!body) {
        const reader = di.inject(aiKubeReaderInjectable);
        const podMetrics = await Promise.all(
          pods.map((pod) =>
            reader.get(
              `/apis/metrics.k8s.io/v1beta1/namespaces/${encodeURIComponent(namespace)}/pods/${encodeURIComponent(pod.metadata?.name ?? "")}`,
            ),
          ),
        );
        const current = formatMetricsServer(podMetrics.filter((metrics): metrics is Json => Boolean(metrics)));

        body = current
          ? `Prometheus returned no data; current usage from metrics-server:\n${current}`
          : "No metrics available: neither Prometheus nor metrics-server answered.";
      }

      const limits = pods[0]?.spec?.containers
        ?.map(
          (container: Json) =>
            `${container.name}: requests ${JSON.stringify(container.resources?.requests ?? {})}, limits ${JSON.stringify(container.resources?.limits ?? {})}`,
        )
        .join("\n");

      return {
        title: `Metrics (${timeRange.label.toLowerCase()})`,
        body: [body, limits ? `\nDeclared resources of ${pods[0].metadata?.name}:\n${limits}` : ""].join("\n").trim(),
      };
    },
  }),
  injectionToken: aiContextSourceInjectionToken,
});

export default metricsAiContextSourceInjectable;
