/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { GitOpsObject } from "./gitops-model";

type Json = Record<string, any>;

export type RolloutStrategy = "Canary" | "BlueGreen" | "Unknown";

export interface RolloutStep {
  index: number;
  /** e.g. "setWeight 20", "pause 10m", "pause (until promoted)", "analysis". */
  label: string;
}

export interface ArgoRollout {
  id: string;
  name: string;
  namespace: string;
  selfLink?: string;
  strategy: RolloutStrategy;
  /** Healthy, Progressing, Paused, Degraded. */
  phase: string;
  message?: string;
  paused: boolean;
  aborted: boolean;
  /** 0-based index of the current canary step; equals `steps.length` when done. */
  currentStep?: number;
  steps: RolloutStep[];
  /** Canary weight the current step set, in percent. */
  setWeight?: number;
  replicas: { desired: number; ready: number; updated: number; available: number };
  stableHash?: string;
  currentHash?: string;
  images: string[];
  /** Blue-green: the active and preview Services. */
  activeService?: string;
  previewService?: string;
  /** Names of the pause conditions, e.g. CanaryPauseStep or BlueGreenPause. */
  pauseReasons: string[];
  object: GitOpsObject;
}

const durationText = (duration: unknown) => (duration === undefined ? "until promoted" : String(duration));

const stepLabel = (step: Json): string => {
  if (step.setWeight !== undefined) return `setWeight ${step.setWeight}%`;
  if (step.pause !== undefined) return `pause ${durationText(step.pause?.duration)}`;
  if (step.analysis)
    return `analysis ${(step.analysis.templates ?? []).map((template: Json) => template.templateName).join(", ")}`.trim();
  if (step.experiment) return "experiment";
  if (step.setCanaryScale) return "setCanaryScale";
  if (step.setHeaderRoute) return "setHeaderRoute";
  if (step.setMirrorRoute) return "setMirrorRoute";

  return Object.keys(step)[0] ?? "step";
};

/** The weight the canary has after `currentStep`: the last setWeight before it. */
export const weightAt = (steps: Json[], currentStep: number | undefined) => {
  if (currentStep === undefined) return undefined;

  let weight = 0;

  for (const step of steps.slice(0, currentStep)) {
    if (typeof step.setWeight === "number") weight = step.setWeight;
  }

  return currentStep >= steps.length && steps.length ? 100 : weight;
};

export const toArgoRollout = (object: GitOpsObject): ArgoRollout | undefined => {
  if (!object.apiVersion.startsWith("argoproj.io/") || object.kind !== "Rollout") {
    return undefined;
  }

  const spec = (object.spec ?? {}) as Json;
  const status = (object.status ?? {}) as Json;
  const canary = spec.strategy?.canary;
  const blueGreen = spec.strategy?.blueGreen;
  const steps: Json[] = canary?.steps ?? [];
  const currentStep = canary ? (status.currentStepIndex ?? (steps.length ? 0 : undefined)) : undefined;
  const containers: Json[] = spec.template?.spec?.containers ?? [];

  return {
    id: `${object.metadata.namespace}/${object.metadata.name}`,
    name: object.metadata.name,
    namespace: object.metadata.namespace ?? "",
    selfLink: object.metadata.selfLink,
    strategy: canary ? "Canary" : blueGreen ? "BlueGreen" : "Unknown",
    phase: status.phase ?? (spec.paused ? "Paused" : "Unknown"),
    message: status.message,
    paused: Boolean(spec.paused) || Boolean(status.pauseConditions?.length) || Boolean(status.controllerPause),
    aborted: Boolean(status.abort),
    currentStep,
    steps: steps.map((step, index) => ({ index, label: stepLabel(step) })),
    setWeight: canary ? weightAt(steps, currentStep) : undefined,
    replicas: {
      desired: spec.replicas ?? 1,
      ready: status.readyReplicas ?? 0,
      updated: status.updatedReplicas ?? 0,
      available: status.availableReplicas ?? 0,
    },
    stableHash: status.stableRS,
    currentHash: status.currentPodHash,
    images: containers.map((container) => `${container.name}=${container.image}`),
    activeService: blueGreen?.activeService,
    previewService: blueGreen?.previewService,
    pauseReasons: (status.pauseConditions ?? []).map((condition: Json) => condition.reason).filter(Boolean),
    object,
  };
};

export type RolloutActionType = "promote" | "promoteFull" | "abort" | "retry" | "restart" | "pause" | "resume";

export interface RolloutPatch {
  /** Main resource or the status subresource; Argo Rollouts reads both. */
  subresource?: "status";
  patch: Json;
}

/**
 * The merge patches `kubectl argo rollouts` sends for each action. Status
 * patches go to the status subresource.
 */
export const rolloutPatches = (rollout: ArgoRollout, action: RolloutActionType, now = new Date()): RolloutPatch[] => {
  switch (action) {
    case "pause":
      return [{ patch: { spec: { paused: true } } }];
    case "resume":
      return [{ patch: { spec: { paused: false } } }];
    case "restart":
      return [{ patch: { spec: { restartAt: now.toISOString().replace(/\.\d{3}Z$/, "Z") } } }];
    case "abort":
      return [{ subresource: "status", patch: { status: { abort: true } } }];
    case "retry":
      return [{ subresource: "status", patch: { status: { abort: false } } }];
    case "promoteFull":
      return [
        ...((rollout.object.spec as Json | undefined)?.paused ? [{ patch: { spec: { paused: false } } }] : []),
        { subresource: "status", patch: { status: { promoteFull: true } } },
      ];
    case "promote": {
      const patches: RolloutPatch[] = (rollout.object.spec as Json | undefined)?.paused
        ? [{ patch: { spec: { paused: false } } }]
        : [];
      const status: Json = { pauseConditions: null };

      if (
        rollout.strategy === "Canary" &&
        rollout.currentStep !== undefined &&
        rollout.currentStep < rollout.steps.length
      ) {
        status.currentStepIndex = rollout.currentStep + 1;
      }

      return [...patches, { subresource: "status", patch: { status } }];
    }
  }
};

export const availableRolloutActions = (rollout: ArgoRollout): RolloutActionType[] => {
  const actions: RolloutActionType[] = [];
  const done = rollout.phase === "Healthy" && !rollout.paused;

  if (rollout.aborted) {
    actions.push("retry");
  } else if (!done) {
    actions.push("promote", "promoteFull", "abort");
  }

  actions.push((rollout.object.spec as Json | undefined)?.paused ? "resume" : "pause", "restart");

  return actions;
};

export const rolloutActionLabels: Record<RolloutActionType, string> = {
  promote: "Promote",
  promoteFull: "Promote full",
  abort: "Abort",
  retry: "Retry",
  restart: "Restart",
  pause: "Pause",
  resume: "Resume",
};

export const describeRolloutAction = (rollout: ArgoRollout, action: RolloutActionType) => {
  const target = `Rollout ${rollout.namespace}/${rollout.name}`;

  switch (action) {
    case "promote":
      return `Promote ${target} to its next step${rollout.currentStep !== undefined ? ` (step ${rollout.currentStep + 1} of ${rollout.steps.length})` : ""}?`;
    case "promoteFull":
      return `Promote ${target} fully, skipping all remaining steps and analysis?`;
    case "abort":
      return `Abort ${target}? Traffic goes back to the stable version and the canary scales down.`;
    case "retry":
      return `Retry the aborted update of ${target}?`;
    case "restart":
      return `Restart all pods of ${target}? They are replaced gradually.`;
    case "pause":
      return `Pause ${target}?`;
    case "resume":
      return `Resume ${target}?`;
  }
};
