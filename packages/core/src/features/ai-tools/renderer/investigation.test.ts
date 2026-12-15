/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { buildAiPrompt, defaultAiTimeRange, redactSensitiveText } from "../common/ask-ai-request";
import { isAllowedAiRead } from "./ai-kube-reader.injectable";
import { formatDependencies, investigate } from "./investigation";

import type { AiKubeReader } from "./ai-kube-reader.injectable";

const now = new Date().toISOString();

const objects: Record<string, any> = {
  "/apis/apps/v1/namespaces/shop/deployments/web": {
    kind: "Deployment",
    metadata: { name: "web", namespace: "shop", uid: "d1" },
    spec: { selector: { matchLabels: { app: "web" } } },
  },
  "/api/v1/namespaces/shop/pods": {
    items: [
      {
        metadata: {
          name: "web-abc",
          labels: { app: "web" },
          ownerReferences: [{ controller: true, kind: "ReplicaSet", apiVersion: "apps/v1", name: "web-1" }],
        },
        spec: {
          nodeName: "node-a",
          volumes: [
            { name: "data", persistentVolumeClaim: { claimName: "data" } },
            { name: "creds", secret: { secretName: "db-creds" } },
          ],
          containers: [{ name: "app" }],
        },
        status: {
          phase: "Running",
          containerStatuses: [
            { name: "app", restartCount: 4, ready: false, state: { waiting: { reason: "CrashLoopBackOff" } } },
          ],
        },
      },
    ],
  },
  "/api/v1/namespaces/shop/events": {
    items: [
      {
        reason: "BackOff",
        type: "Warning",
        message: "Back-off restarting",
        lastTimestamp: now,
        involvedObject: { kind: "Pod", name: "web-abc" },
      },
      {
        reason: "Pulled",
        message: "other pod",
        lastTimestamp: now,
        involvedObject: { kind: "Pod", name: "unrelated" },
      },
      {
        reason: "Old",
        message: "too old",
        lastTimestamp: "2000-01-01T00:00:00Z",
        involvedObject: { kind: "Pod", name: "web-abc" },
      },
    ],
  },
  "/api/v1/namespaces/shop/services": { items: [{ metadata: { name: "web" }, spec: { selector: { app: "web" } } }] },
  "/api/v1/namespaces/shop/endpoints/web": { subsets: [{ notReadyAddresses: [{ ip: "10.0.0.1" }] }] },
  "/apis/autoscaling/v2/namespaces/shop/horizontalpodautoscalers": { items: [] },
  "/api/v1/namespaces/shop/persistentvolumeclaims/data": {
    metadata: { name: "data" },
    spec: {},
    status: { phase: "Bound" },
  },
  "/api/v1/nodes/node-a": { metadata: { name: "node-a" }, status: { conditions: [{ type: "Ready", status: "True" }] } },
};

const reader: AiKubeReader = {
  get: async (path) => {
    expect(isAllowedAiRead(path)).toBe(true);

    return objects[path];
  },
  list: async (path) => objects[path]?.items ?? [],
};

describe("investigate", () => {
  it("correlates a Deployment with its pods, events in range, services, claims and nodes", async () => {
    const result = await investigate(
      reader,
      { type: "resource", resource: { kind: "Deployment", apiVersion: "apps/v1", name: "web", namespace: "shop" } },
      defaultAiTimeRange,
    );

    expect(result?.pods).toHaveLength(1);
    expect(result?.events.map((event) => event.reason)).toEqual(["BackOff"]);
    expect(result?.findings.map((finding) => finding.category)).toEqual(
      expect.arrayContaining(["crash", "networking"]),
    );

    const text = formatDependencies(result!);

    expect(text).toContain("Service web (ClusterIP): 0 ready / 1 not-ready endpoints");
    expect(text).toContain("PersistentVolumeClaim data: Bound");
    expect(text).toContain("Referenced Secrets (names only, contents never read): db-creds");
  });
});

describe("AI read policy and prompt", () => {
  it("never reads Secrets or interactive subresources", () => {
    expect(isAllowedAiRead("/api/v1/namespaces/shop/secrets/db-creds")).toBe(false);
    expect(isAllowedAiRead("/api/v1/namespaces/shop/pods/web/exec")).toBe(false);
    expect(isAllowedAiRead("/api/v1/namespaces/shop/pods")).toBe(true);
  });

  it("redacts kubeconfig credentials", () => {
    const text = redactSensitiveText("client-key-data: LS0tLS1CRUdJTiBSU0EgUFJJVkFURSBLRVk=\nserver: https://k8s");

    expect(text).toContain("client-key-data: <redacted>");
    expect(text).toContain("server: https://k8s");
  });

  it("asks for cause, evidence, uncertainty and next step in the user's language, with the time range", () => {
    const prompt = buildAiPrompt({
      question: "რატომ ვარდება?",
      target: { type: "cluster" },
      sections: [],
      timeRange: defaultAiTimeRange,
    });

    expect(prompt).toContain("Answer in the language the question is written in.");
    expect(prompt).toContain("Likely cause");
    expect(prompt).toContain("Uncertainty");
    expect(prompt).toContain("Time range of the investigation: last hour");
  });
});
