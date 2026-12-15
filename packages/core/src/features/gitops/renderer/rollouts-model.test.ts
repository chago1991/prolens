/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { availableRolloutActions, rolloutPatches, toArgoRollout, weightAt } from "./rollouts-model";

import type { GitOpsObject } from "./gitops-model";

const canary = (status: Record<string, unknown>, spec: Record<string, unknown> = {}): GitOpsObject =>
  ({
    apiVersion: "argoproj.io/v1alpha1",
    kind: "Rollout",
    metadata: { name: "web", namespace: "shop", selfLink: "/apis/argoproj.io/v1alpha1/namespaces/shop/rollouts/web" },
    spec: {
      replicas: 4,
      strategy: {
        canary: { steps: [{ setWeight: 20 }, { pause: {} }, { setWeight: 50 }, { pause: { duration: "10m" } }] },
      },
      template: { spec: { containers: [{ name: "app", image: "web:2" }] } },
      ...spec,
    },
    status,
  }) as GitOpsObject;

describe("toArgoRollout", () => {
  it("reads the canary step, weight and pause", () => {
    const rollout = toArgoRollout(
      canary({
        phase: "Paused",
        currentStepIndex: 1,
        pauseConditions: [{ reason: "CanaryPauseStep" }],
        stableRS: "abc",
        currentPodHash: "def",
        readyReplicas: 4,
      }),
    )!;

    expect(rollout).toMatchObject({
      strategy: "Canary",
      phase: "Paused",
      paused: true,
      currentStep: 1,
      setWeight: 20,
      pauseReasons: ["CanaryPauseStep"],
      images: ["app=web:2"],
    });
    expect(rollout.steps.map((step) => step.label)).toEqual([
      "setWeight 20%",
      "pause until promoted",
      "setWeight 50%",
      "pause 10m",
    ]);
  });

  it("ignores objects that are not Rollouts", () => {
    expect(toArgoRollout({ ...canary({}), kind: "Application" } as GitOpsObject)).toBeUndefined();
  });

  it("reports 100% once every step is done", () => {
    expect(weightAt([{ setWeight: 20 }, { pause: {} }], 2)).toBe(100);
  });
});

describe("rolloutPatches", () => {
  const paused = toArgoRollout(
    canary({ phase: "Paused", currentStepIndex: 1, pauseConditions: [{ reason: "CanaryPauseStep" }] }),
  )!;

  it("promotes to the next step through the status subresource", () => {
    expect(rolloutPatches(paused, "promote")).toEqual([
      { subresource: "status", patch: { status: { pauseConditions: null, currentStepIndex: 2 } } },
    ]);
  });

  it("unpauses a manually paused rollout before promoting fully", () => {
    const manual = toArgoRollout(canary({ phase: "Paused", currentStepIndex: 1 }, { paused: true }))!;

    expect(rolloutPatches(manual, "promoteFull")).toEqual([
      { patch: { spec: { paused: false } } },
      { subresource: "status", patch: { status: { promoteFull: true } } },
    ]);
  });

  it("aborts, retries and restarts as kubectl argo rollouts does", () => {
    expect(rolloutPatches(paused, "abort")).toEqual([{ subresource: "status", patch: { status: { abort: true } } }]);
    expect(rolloutPatches(paused, "retry")).toEqual([{ subresource: "status", patch: { status: { abort: false } } }]);
    expect(rolloutPatches(paused, "restart", new Date("2026-12-15T10:00:00.123Z"))).toEqual([
      { patch: { spec: { restartAt: "2026-12-15T10:00:00Z" } } },
    ]);
  });

  it("offers retry only for an aborted rollout and no promote for a finished one", () => {
    expect(availableRolloutActions(toArgoRollout(canary({ phase: "Degraded", abort: true }))!)).toEqual([
      "retry",
      "pause",
      "restart",
    ]);
    expect(availableRolloutActions(toArgoRollout(canary({ phase: "Healthy", currentStepIndex: 4 }))!)).toEqual([
      "pause",
      "restart",
    ]);
  });
});
