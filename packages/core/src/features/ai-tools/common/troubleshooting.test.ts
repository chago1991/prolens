/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { diagnose, formatFindings, formatRolloutHistory, podSelectorOf, summarizeSeries } from "./troubleshooting";

const pod = (overrides: Record<string, any> = {}) => ({
  metadata: { name: "web-1", namespace: "shop", labels: { app: "web" } },
  spec: { nodeName: "node-a", containers: [{ name: "app" }] },
  status: { phase: "Running", containerStatuses: [] },
  ...overrides,
});

describe("diagnose", () => {
  it("finds OOMKilled containers first, with evidence and a read-only check", () => {
    const findings = diagnose({
      namespace: "shop",
      events: [],
      pods: [
        pod({
          status: {
            phase: "Running",
            containerStatuses: [
              {
                name: "app",
                restartCount: 5,
                state: { waiting: { reason: "CrashLoopBackOff" } },
                lastState: { terminated: { reason: "OOMKilled", exitCode: 137 } },
              },
            ],
          },
        }),
      ],
    });

    expect(findings[0]).toMatchObject({ category: "crash", confidence: 3 });
    expect(findings[0].summary).toContain("OOMKilled");
    expect(findings[0].nextStep).toMatch(/^kubectl top pod web-1/);
  });

  it("names the scheduling cause from FailedScheduling events", () => {
    const findings = diagnose({
      namespace: "shop",
      pods: [
        pod({
          spec: { containers: [] },
          status: {
            phase: "Pending",
            conditions: [{ type: "PodScheduled", status: "False", reason: "Unschedulable" }],
          },
        }),
      ],
      events: [
        {
          reason: "FailedScheduling",
          message: "0/3 nodes are available: 3 Insufficient memory, 1 node(s) had untolerated taint {dedicated: db}.",
          involvedObject: { kind: "Pod", name: "web-1" },
        },
      ],
    });

    expect(findings[0].category).toBe("scheduling");
    expect(findings[0].summary).toContain("insufficient resources");
    expect(findings[0].summary).toContain("untolerated taints");
  });

  it("reports Services without ready endpoints, unbound claims, failing HPAs and unhealthy CNPG clusters", () => {
    const categories = diagnose({
      namespace: "shop",
      pods: [pod()],
      events: [],
      services: [
        {
          service: { metadata: { name: "web" }, spec: { selector: { app: "web" } } },
          readyEndpoints: 0,
          notReadyEndpoints: 0,
        },
      ],
      pvcs: [{ metadata: { name: "data" }, spec: {}, status: { phase: "Pending" } }],
      hpas: [
        {
          metadata: { name: "web" },
          spec: { maxReplicas: 5 },
          status: {
            currentReplicas: 2,
            conditions: [
              { type: "ScalingActive", status: "False", reason: "FailedGetResourceMetric", message: "no metrics" },
            ],
          },
        },
      ],
      cnpgClusters: [
        {
          metadata: { name: "pg", namespace: "shop" },
          spec: { instances: 3 },
          status: { phase: "Failing over", readyInstances: 1 },
        },
      ],
    }).map((finding) => finding.category);

    expect(categories).toEqual(expect.arrayContaining(["networking", "storage", "autoscaling", "database"]));
  });

  it("says so when no pattern matches", () => {
    expect(formatFindings(diagnose({ namespace: "shop", pods: [pod()], events: [] }))).toContain(
      "no known failure pattern",
    );
  });
});

describe("formatRolloutHistory", () => {
  it("orders revisions newest first and names the changed images", () => {
    const replicaSet = (revision: number, image: string) => ({
      metadata: {
        name: `web-${revision}`,
        creationTimestamp: `2026-12-0${revision}T00:00:00Z`,
        annotations: { "deployment.kubernetes.io/revision": String(revision) },
      },
      spec: { template: { spec: { containers: [{ name: "app", image }] } } },
      status: { replicas: 1, readyReplicas: revision === 2 ? 0 : 1 },
    });
    const text = formatRolloutHistory([replicaSet(1, "web:1"), replicaSet(2, "web:2")]);

    expect(text.indexOf("revision 2")).toBeLessThan(text.indexOf("revision 1"));
    expect(text).toContain("changed from previous revision: app=web:2");
    expect(text).toContain("0/1 ready");
  });
});

describe("helpers", () => {
  it("reads the pod selector of workloads and Services", () => {
    expect(podSelectorOf({ kind: "Deployment", spec: { selector: { matchLabels: { app: "web" } } } })).toEqual({
      app: "web",
    });
    expect(podSelectorOf({ kind: "Service", spec: { selector: { app: "web" } } })).toEqual({ app: "web" });
    expect(podSelectorOf({ kind: "Pod" })).toBeUndefined();
  });

  it("summarizes a series", () => {
    expect(
      summarizeSeries([
        [1, "1"],
        [2, "3"],
        [3, "NaN"],
      ]),
    ).toEqual({ min: 1, max: 3, avg: 2, last: 3 });
    expect(summarizeSeries([])).toBeUndefined();
  });
});
