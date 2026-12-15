/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/**
 * Cost allocation from an OpenCost (or Kubecost) installation in the
 * cluster, read through the Kubernetes API server's service proxy. ProLens
 * computes no prices itself; it shows what the cost model reports, plus
 * right-sizing estimates from requested versus used CPU and memory.
 */

type Json = Record<string, any>;

export type CostProvider = "OpenCost" | "Kubecost";

export interface CostEndpoint {
  provider: CostProvider;
  namespace: string;
  service: string;
  port: number;
  /** Path of the allocation API on that service. */
  allocationPath: string;
}

export const costAggregations = ["namespace", "controller", "pod", "node", "label:app"] as const;
export type CostAggregation = (typeof costAggregations)[number];

export const costWindows = [
  { id: "24h", label: "Last 24 hours", days: 1 },
  { id: "7d", label: "Last 7 days", days: 7 },
  { id: "30d", label: "Last 30 days", days: 30 },
] as const;
export type CostWindow = (typeof costWindows)[number]["id"];

export interface CostRow {
  name: string;
  cpuCost: number;
  ramCost: number;
  gpuCost: number;
  pvCost: number;
  networkCost: number;
  loadBalancerCost: number;
  totalCost: number;
  /** 0–1, when the model reports it. */
  efficiency?: number;
  cpuRequest?: number;
  cpuUsage?: number;
  ramRequest?: number;
  ramUsage?: number;
  /** Estimated cost of requests that were not used, over the window. */
  idleRequestCost: number;
  /** True for OpenCost's __idle__ and __unallocated__ rows. */
  special: boolean;
}

export interface CostServiceCandidate {
  provider: CostProvider;
  labelSelector: string;
  port: number;
  allocationPath: string;
}

/** The service selectors the cost models are installed with, in order of preference. */
export const costServiceCandidates: CostServiceCandidate[] = [
  {
    provider: "OpenCost",
    labelSelector: "app.kubernetes.io/name=opencost",
    port: 9003,
    allocationPath: "/allocation/compute",
  },
  { provider: "OpenCost", labelSelector: "app=opencost", port: 9003, allocationPath: "/allocation/compute" },
  { provider: "Kubecost", labelSelector: "app=cost-analyzer", port: 9090, allocationPath: "/model/allocation" },
];

/** Picks the service of a candidate, preferring the port the model listens on. */
export const endpointFromService = (candidate: CostServiceCandidate, service: Json): CostEndpoint | undefined => {
  const ports: Json[] = service.spec?.ports ?? [];
  const port = ports.find((entry) => entry.port === candidate.port) ?? ports[0];

  if (!service.metadata?.name || !port) {
    return undefined;
  }

  return {
    provider: candidate.provider,
    namespace: service.metadata.namespace,
    service: service.metadata.name,
    port: port.port,
    allocationPath: candidate.allocationPath,
  };
};

export const allocationRequestPath = (endpoint: CostEndpoint) =>
  `/api/v1/namespaces/${encodeURIComponent(endpoint.namespace)}/services/${encodeURIComponent(`${endpoint.service}:${endpoint.port}`)}/proxy${endpoint.allocationPath}`;

export const allocationQuery = (window: CostWindow, aggregate: CostAggregation) => ({
  window,
  aggregate,
  accumulate: "true",
  includeIdle: "true",
});

const number = (value: unknown) => {
  const parsed = Number(value);

  return Number.isFinite(parsed) ? parsed : 0;
};

const optional = (value: unknown) => {
  const parsed = Number(value);

  return value === undefined || value === null || !Number.isFinite(parsed) ? undefined : parsed;
};

/** The part of a cost that was requested but not used: cost × (1 − usage ÷ request). */
const unusedShare = (cost: number, request?: number, usage?: number) =>
  request && usage !== undefined && request > 0 ? cost * Math.max(0, 1 - usage / request) : 0;

export const toCostRow = (name: string, allocation: Json): CostRow => {
  const cpuCost = number(allocation.cpuCost);
  const ramCost = number(allocation.ramCost);
  const gpuCost = number(allocation.gpuCost);
  const pvCost = number(allocation.pvCost);
  const networkCost = number(allocation.networkCost);
  const loadBalancerCost = number(allocation.loadBalancerCost);
  const cpuRequest = optional(allocation.cpuCoreRequestAverage);
  const cpuUsage = optional(allocation.cpuCoreUsageAverage);
  const ramRequest = optional(allocation.ramByteRequestAverage);
  const ramUsage = optional(allocation.ramByteUsageAverage);

  return {
    name: allocation.name ?? name,
    cpuCost,
    ramCost,
    gpuCost,
    pvCost,
    networkCost,
    loadBalancerCost,
    totalCost: optional(allocation.totalCost) ?? cpuCost + ramCost + gpuCost + pvCost + networkCost + loadBalancerCost,
    efficiency: optional(allocation.totalEfficiency),
    cpuRequest,
    cpuUsage,
    ramRequest,
    ramUsage,
    idleRequestCost: unusedShare(cpuCost, cpuRequest, cpuUsage) + unusedShare(ramCost, ramRequest, ramUsage),
    special: name.startsWith("__"),
  };
};

/**
 * Rows of an allocation response, most expensive first. Accepts both the
 * accumulated form (`data: [{…}]`) and a list of steps, which it sums.
 */
export const parseAllocationResponse = (response: Json): CostRow[] => {
  if (response?.code !== undefined && response.code !== 200) {
    throw new Error(response.message ?? `The cost model answered with code ${response.code}`);
  }

  const steps: Json[] = Array.isArray(response?.data) ? response.data : response?.data ? [response.data] : [];
  const totals = new Map<string, CostRow>();

  for (const step of steps) {
    for (const [name, allocation] of Object.entries(step ?? {})) {
      if (!allocation || typeof allocation !== "object") continue;

      const row = toCostRow(name, allocation as Json);
      const existing = totals.get(name);

      totals.set(
        name,
        existing
          ? {
              ...existing,
              cpuCost: existing.cpuCost + row.cpuCost,
              ramCost: existing.ramCost + row.ramCost,
              gpuCost: existing.gpuCost + row.gpuCost,
              pvCost: existing.pvCost + row.pvCost,
              networkCost: existing.networkCost + row.networkCost,
              loadBalancerCost: existing.loadBalancerCost + row.loadBalancerCost,
              totalCost: existing.totalCost + row.totalCost,
              idleRequestCost: existing.idleRequestCost + row.idleRequestCost,
            }
          : row,
      );
    }
  }

  return [...totals.values()].sort((left, right) => right.totalCost - left.totalCost);
};

export interface CostSummary {
  total: number;
  /** Total projected to 30 days from the window's rate. */
  monthly: number;
  idle: number;
  idleRequests: number;
}

export const summarizeCosts = (rows: readonly CostRow[], windowDays: number): CostSummary => {
  const total = rows.reduce((sum, row) => sum + row.totalCost, 0);

  return {
    total,
    monthly: windowDays > 0 ? (total / windowDays) * 30 : total,
    idle: rows.filter((row) => row.name === "__idle__").reduce((sum, row) => sum + row.totalCost, 0),
    idleRequests: rows.filter((row) => !row.special).reduce((sum, row) => sum + row.idleRequestCost, 0),
  };
};

export const formatMoney = (value: number) =>
  value >= 100 ? `$${value.toFixed(0)}` : value >= 1 ? `$${value.toFixed(2)}` : `$${value.toFixed(3)}`;
