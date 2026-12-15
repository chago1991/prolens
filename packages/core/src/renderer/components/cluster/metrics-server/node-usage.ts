/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { cpuUnitsToNumber, unitsToBytes } from "@freelensapp/utilities";

type Json = Record<string, any>;

export interface NodeUsage {
  name: string;
  cpuUsed: number;
  cpuAllocatable: number;
  memoryUsed: number;
  memoryAllocatable: number;
}

export interface ClusterUsage {
  cpuUsed: number;
  cpuAllocatable: number;
  memoryUsed: number;
  memoryAllocatable: number;
  /** Nodes with metrics, busiest first by the larger of CPU and memory share. */
  nodes: NodeUsage[];
  /** Nodes metrics-server reported nothing for. */
  missing: string[];
}

const cpu = (value: unknown) => Number(cpuUnitsToNumber(String(value ?? "0"))) || 0;
const bytes = (value: unknown) => Number(unitsToBytes(String(value ?? "0"))) || 0;

export const shareOf = (used: number, total: number) => (total > 0 ? used / total : 0);

/**
 * Current usage of the cluster from metrics-server (`metrics.k8s.io`), against
 * the nodes' allocatable capacity, as `kubectl top nodes` shows it.
 */
export const summarizeNodeUsage = (nodes: Json[], nodeMetrics: Json[]): ClusterUsage => {
  const metricsByName = new Map(nodeMetrics.map((metrics) => [metrics.metadata?.name, metrics]));
  const usages: NodeUsage[] = [];
  const missing: string[] = [];

  for (const node of nodes) {
    const name = String(node.metadata?.name ?? "");
    const metrics = metricsByName.get(name);

    if (!metrics?.usage) {
      missing.push(name);
      continue;
    }

    usages.push({
      name,
      cpuUsed: cpu(metrics.usage.cpu),
      cpuAllocatable: cpu(node.status?.allocatable?.cpu ?? node.status?.capacity?.cpu),
      memoryUsed: bytes(metrics.usage.memory),
      memoryAllocatable: bytes(node.status?.allocatable?.memory ?? node.status?.capacity?.memory),
    });
  }

  const sum = (key: keyof Omit<NodeUsage, "name">) => usages.reduce((total, usage) => total + usage[key], 0);
  const busiest = (usage: NodeUsage) =>
    Math.max(shareOf(usage.cpuUsed, usage.cpuAllocatable), shareOf(usage.memoryUsed, usage.memoryAllocatable));

  return {
    cpuUsed: sum("cpuUsed"),
    cpuAllocatable: sum("cpuAllocatable"),
    memoryUsed: sum("memoryUsed"),
    memoryAllocatable: sum("memoryAllocatable"),
    nodes: usages.sort((left, right) => busiest(right) - busiest(left)),
    missing,
  };
};
