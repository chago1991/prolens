/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/**
 * Read-only troubleshooting heuristics for Ask AI. They turn the objects
 * around a resource (its pods, events, volumes, services, autoscalers, nodes
 * and CloudNativePG clusters) into findings with evidence, so the assistant
 * starts from what ProLens already saw. Pure functions over plain JSON: no
 * cluster access, nothing here can change anything.
 */

export interface EventLike {
  type?: string;
  reason?: string;
  message?: string;
  count?: number;
  lastTimestamp?: string;
  eventTime?: string;
  firstTimestamp?: string;
  involvedObject?: { kind?: string; name?: string; namespace?: string };
  metadata?: { creationTimestamp?: string };
}

type Json = Record<string, any>;

export type FindingCategory =
  | "crash"
  | "image"
  | "scheduling"
  | "probe"
  | "storage"
  | "networking"
  | "autoscaling"
  | "database"
  | "node";

export interface TroubleshootingFinding {
  category: FindingCategory;
  /** Higher means more likely to be the cause; 1–3. */
  confidence: 1 | 2 | 3;
  summary: string;
  evidence: string[];
  /** The safest read-only check that confirms it. */
  nextStep: string;
}

export interface TroubleshootingInput {
  namespace: string;
  pods: Json[];
  events: EventLike[];
  pvcs?: Json[];
  services?: { service: Json; readyEndpoints: number; notReadyEndpoints: number }[];
  hpas?: Json[];
  nodes?: Json[];
  cnpgClusters?: Json[];
}

const oneLine = (text: unknown) =>
  String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();

const nameOf = (object: Json | undefined) => String(object?.metadata?.name ?? "");

const containerStatusesOf = (pod: Json): Json[] => [
  ...(pod.status?.initContainerStatuses ?? []),
  ...(pod.status?.containerStatuses ?? []),
];

const eventsWith = (events: EventLike[], reasons: string[]) =>
  events.filter((event) => event.reason && reasons.includes(event.reason));

const eventEvidence = (events: EventLike[], limit = 3) =>
  events.slice(0, limit).map((event) => {
    const object = event.involvedObject;
    const count = event.count && event.count > 1 ? ` x${event.count}` : "";

    return `event ${event.reason}${count} on ${object?.kind ?? ""} ${object?.name ?? ""}: ${oneLine(event.message)}`;
  });

const parsePodSelector = (selector: Json | undefined) => (selector && typeof selector === "object" ? selector : {});

/** True when every key of `selector` matches `labels`. */
export const selectorMatches = (selector: Record<string, string> | undefined, labels: Record<string, string> = {}) =>
  Boolean(selector && Object.keys(selector).length) &&
  Object.entries(selector ?? {}).every(([key, value]) => labels[key] === value);

const crashFindings = (pods: Json[]): TroubleshootingFinding[] => {
  const findings: TroubleshootingFinding[] = [];

  for (const pod of pods) {
    for (const status of containerStatusesOf(pod)) {
      const waiting = status.state?.waiting;
      const terminated = status.state?.terminated;
      const last = status.lastState?.terminated;
      const where = `${nameOf(pod)}/${status.name}`;

      if (last?.reason === "OOMKilled" || terminated?.reason === "OOMKilled") {
        findings.push({
          category: "crash",
          confidence: 3,
          summary: `Container ${where} is killed for exceeding its memory limit (OOMKilled).`,
          evidence: [
            `last termination OOMKilled, exit code ${last?.exitCode ?? terminated?.exitCode ?? 137}`,
            `restarts ${status.restartCount ?? 0}`,
          ],
          nextStep: `kubectl top pod ${nameOf(pod)} -n ${pod.metadata?.namespace} --containers, and compare with the memory limit`,
        });
      } else if (waiting?.reason === "CrashLoopBackOff" || (status.restartCount ?? 0) >= 3) {
        findings.push({
          category: "crash",
          confidence: waiting?.reason === "CrashLoopBackOff" ? 3 : 2,
          summary: `Container ${where} keeps restarting${waiting?.reason ? ` (${waiting.reason})` : ""}.`,
          evidence: [
            `restarts ${status.restartCount ?? 0}`,
            last ? `previous run ended ${last.reason ?? "Error"} with exit code ${last.exitCode}` : undefined,
            waiting?.message ? oneLine(waiting.message) : undefined,
          ].filter((line): line is string => Boolean(line)),
          nextStep: `kubectl logs ${nameOf(pod)} -n ${pod.metadata?.namespace} -c ${status.name} --previous`,
        });
      }

      if (["ImagePullBackOff", "ErrImagePull", "InvalidImageName"].includes(waiting?.reason)) {
        findings.push({
          category: "image",
          confidence: 3,
          summary: `Image of ${where} cannot be pulled (${waiting.reason}).`,
          evidence: [`image ${status.image ?? "?"}`, oneLine(waiting.message)].filter(Boolean),
          nextStep: "Check the image name and tag, the registry's reachability and the pod's imagePullSecrets",
        });
      }

      if (["CreateContainerConfigError", "CreateContainerError"].includes(waiting?.reason)) {
        findings.push({
          category: "crash",
          confidence: 3,
          summary: `Container ${where} cannot be created (${waiting.reason}).`,
          evidence: [oneLine(waiting.message)].filter(Boolean),
          nextStep: "Check that the referenced ConfigMaps, Secrets and keys exist (kubectl describe pod)",
        });
      }
    }
  }

  return findings;
};

const schedulingFindings = ({ pods, events, nodes = [] }: TroubleshootingInput): TroubleshootingFinding[] => {
  const pending = pods.filter(
    (pod) =>
      pod.status?.phase === "Pending" &&
      (pod.status?.conditions ?? []).some(
        (condition: Json) => condition.type === "PodScheduled" && condition.status === "False",
      ),
  );
  const failed = eventsWith(events, ["FailedScheduling"]);

  if (!pending.length && !failed.length) {
    return [];
  }

  const messages = [
    ...failed.map((event) => event.message ?? ""),
    ...pending.flatMap((pod) =>
      (pod.status?.conditions ?? [])
        .filter((condition: Json) => condition.type === "PodScheduled")
        .map((condition: Json) => condition.message ?? ""),
    ),
  ].join(" ");
  const causes = [
    /Insufficient (cpu|memory|ephemeral-storage|nvidia\.com\/gpu|pods)/i.test(messages) && "insufficient resources",
    /untolerated taint|had taint/i.test(messages) && "untolerated taints",
    /node affinity|node selector|didn't match Pod's node affinity/i.test(messages) && "node selector or affinity",
    /pod anti-affinity|pod affinity/i.test(messages) && "pod (anti-)affinity",
    /unbound immediate PersistentVolumeClaims|volume node affinity conflict/i.test(messages) && "volume binding",
    /exceeded quota/i.test(messages) && "resource quota",
  ].filter((cause): cause is string => Boolean(cause));
  const unschedulable = nodes.filter((node) => node.spec?.unschedulable).map(nameOf);

  return [
    {
      category: "scheduling",
      confidence: failed.length ? 3 : 2,
      summary: `${pending.length || "Some"} pod(s) cannot be scheduled${causes.length ? `: ${causes.join(", ")}` : ""}.`,
      evidence: [
        ...pending.slice(0, 3).map((pod) => `pod ${nameOf(pod)} Pending, not scheduled`),
        ...eventEvidence(failed, 2),
        unschedulable.length ? `cordoned nodes: ${unschedulable.join(", ")}` : undefined,
      ].filter((line): line is string => Boolean(line)),
      nextStep:
        "kubectl describe pod <pending pod>, then compare requests with kubectl describe nodes (Allocated resources) and the nodes' taints",
    },
  ];
};

const probeFindings = ({ events }: TroubleshootingInput): TroubleshootingFinding[] => {
  const unhealthy = eventsWith(events, ["Unhealthy"]);

  if (!unhealthy.length) {
    return [];
  }

  const liveness = unhealthy.some((event) => /liveness/i.test(event.message ?? ""));

  return [
    {
      category: "probe",
      confidence: liveness ? 3 : 2,
      summary: liveness
        ? "Liveness probes fail, so the kubelet restarts the container."
        : "Readiness or startup probes fail, so the pod receives no traffic.",
      evidence: eventEvidence(unhealthy),
      nextStep:
        "Compare the probe's path, port and timeouts with the application's startup time and logs before changing the probe",
    },
  ];
};

const storageFindings = ({ events, pvcs = [], pods }: TroubleshootingInput): TroubleshootingFinding[] => {
  const findings: TroubleshootingFinding[] = [];
  const pendingClaims = pvcs.filter((pvc) => pvc.status?.phase && pvc.status.phase !== "Bound");

  if (pendingClaims.length) {
    findings.push({
      category: "storage",
      confidence: 3,
      summary: `PersistentVolumeClaim(s) not bound: ${pendingClaims.map(nameOf).join(", ")}.`,
      evidence: pendingClaims.map(
        (pvc) =>
          `${nameOf(pvc)} ${pvc.status?.phase}, storageClass ${pvc.spec?.storageClassName ?? "(default)"}, requests ${pvc.spec?.resources?.requests?.storage ?? "?"}`,
      ),
      nextStep: "kubectl describe pvc <name> and check the StorageClass's provisioner and the CSI driver's pods",
    });
  }

  const mountEvents = eventsWith(events, [
    "FailedMount",
    "FailedAttachVolume",
    "VolumeResizeFailed",
    "ProvisioningFailed",
  ]);

  if (mountEvents.length) {
    const multiAttach = mountEvents.some((event) => /Multi-Attach/i.test(event.message ?? ""));

    findings.push({
      category: "storage",
      confidence: 3,
      summary: multiAttach
        ? "A ReadWriteOnce volume is still attached to another node (Multi-Attach)."
        : "Volumes fail to attach, mount or provision.",
      evidence: eventEvidence(mountEvents),
      nextStep: multiAttach
        ? "kubectl get volumeattachments and find the node still holding the volume"
        : "kubectl describe pod and check the CSI driver's logs on the node",
    });
  }

  const missingClaims = pods.flatMap((pod) =>
    (pod.spec?.volumes ?? [])
      .map((volume: Json) => volume.persistentVolumeClaim?.claimName as string | undefined)
      .filter((claim: string | undefined): claim is string => Boolean(claim))
      .filter((claim: string) => pvcs.length && !pvcs.some((pvc) => nameOf(pvc) === claim)),
  );

  if (missingClaims.length) {
    findings.push({
      category: "storage",
      confidence: 2,
      summary: `Pods reference claims that do not exist: ${[...new Set(missingClaims)].join(", ")}.`,
      evidence: missingClaims.slice(0, 3).map((claim) => `persistentVolumeClaim ${claim} not found`),
      nextStep: "kubectl get pvc -n <namespace>",
    });
  }

  return findings;
};

const networkingFindings = ({ services = [], events }: TroubleshootingInput): TroubleshootingFinding[] => {
  const findings: TroubleshootingFinding[] = [];

  for (const { service, readyEndpoints, notReadyEndpoints } of services) {
    if (service.spec?.type === "ExternalName" || !service.spec?.selector) {
      continue;
    }

    if (readyEndpoints === 0) {
      findings.push({
        category: "networking",
        confidence: 3,
        summary: `Service ${nameOf(service)} has no ready endpoints, so it drops traffic.`,
        evidence: [
          `selector ${JSON.stringify(service.spec.selector)}`,
          `${notReadyEndpoints} not-ready endpoint(s)`,
          `ports ${(service.spec.ports ?? []).map((port: Json) => `${port.port}->${port.targetPort ?? port.port}`).join(", ")}`,
        ],
        nextStep: notReadyEndpoints
          ? "The pods exist but are not ready: check their readiness probes"
          : `kubectl get endpointslices -n <namespace> -l kubernetes.io/service-name=${nameOf(service)}, and compare the selector with the pods' labels`,
      });
    }
  }

  const networkEvents = eventsWith(events, ["FailedCreatePodSandBox", "NetworkNotReady", "FailedToUpdateEndpoint"]);

  if (networkEvents.length) {
    findings.push({
      category: "networking",
      confidence: 2,
      summary: "Pod networking (CNI) reports failures.",
      evidence: eventEvidence(networkEvents),
      nextStep: "Check the CNI agent pods (for example cilium or aws-node) on the affected node",
    });
  }

  return findings;
};

const autoscalingFindings = ({ hpas = [] }: TroubleshootingInput): TroubleshootingFinding[] =>
  hpas.flatMap((hpa): TroubleshootingFinding[] => {
    const conditions: Json[] = hpa.status?.conditions ?? [];
    const failing = conditions.filter(
      (condition) =>
        (condition.type === "ScalingActive" && condition.status === "False") ||
        (condition.type === "AbleToScale" && condition.status === "False"),
    );
    const limited = conditions.find((condition) => condition.type === "ScalingLimited" && condition.status === "True");
    const atMax = hpa.spec?.maxReplicas !== undefined && (hpa.status?.currentReplicas ?? 0) >= hpa.spec.maxReplicas;

    if (failing.length) {
      return [
        {
          category: "autoscaling",
          confidence: 3,
          summary: `HorizontalPodAutoscaler ${nameOf(hpa)} cannot scale: ${failing.map((condition) => condition.reason).join(", ")}.`,
          evidence: failing.map(
            (condition) => `${condition.type}=False ${condition.reason}: ${oneLine(condition.message)}`,
          ),
          nextStep:
            "Check that metrics-server (or the custom metrics adapter) serves the metric and that the containers set resource requests",
        },
      ];
    }

    if (atMax || limited) {
      return [
        {
          category: "autoscaling",
          confidence: 2,
          summary: `HorizontalPodAutoscaler ${nameOf(hpa)} is at its limit (${hpa.status?.currentReplicas}/${hpa.spec?.maxReplicas} replicas).`,
          evidence: [
            limited ? `ScalingLimited ${limited.reason}: ${oneLine(limited.message)}` : "currentReplicas = maxReplicas",
          ],
          nextStep: "Compare current metrics with the targets (kubectl describe hpa) before raising maxReplicas",
        },
      ];
    }

    return [];
  });

const nodeFindings = ({ nodes = [], pods }: TroubleshootingInput): TroubleshootingFinding[] => {
  const nodeNames = new Set(pods.map((pod) => pod.spec?.nodeName).filter(Boolean));

  return nodes
    .filter((node) => nodeNames.has(nameOf(node)))
    .flatMap((node): TroubleshootingFinding[] => {
      const conditions: Json[] = node.status?.conditions ?? [];
      const notReady = conditions.find((condition) => condition.type === "Ready" && condition.status !== "True");
      const pressure = conditions.filter(
        (condition) => condition.type?.endsWith("Pressure") && condition.status === "True",
      );

      if (!notReady && !pressure.length) {
        return [];
      }

      return [
        {
          category: "node",
          confidence: notReady ? 3 : 2,
          summary: `Node ${nameOf(node)} that runs the pods is ${notReady ? "not Ready" : "under pressure"}.`,
          evidence: [notReady, ...pressure]
            .filter((condition): condition is Json => Boolean(condition))
            .map(
              (condition) =>
                `${condition.type}=${condition.status} ${condition.reason ?? ""}: ${oneLine(condition.message)}`,
            ),
          nextStep: `kubectl describe node ${nameOf(node)}`,
        },
      ];
    });
};

const cnpgFindings = ({ cnpgClusters = [] }: TroubleshootingInput): TroubleshootingFinding[] =>
  cnpgClusters.flatMap((cluster): TroubleshootingFinding[] => {
    const status = cluster.status ?? {};
    const instances = cluster.spec?.instances ?? status.instances;
    const ready = status.readyInstances ?? 0;
    const phase = String(status.phase ?? "");
    const healthy = /healthy/i.test(phase) && ready >= (instances ?? 0);

    if (healthy) {
      return [];
    }

    const notReadyConditions = (status.conditions ?? []).filter((condition: Json) => condition.status === "False");

    return [
      {
        category: "database",
        confidence: ready === 0 ? 3 : 2,
        summary: `CloudNativePG cluster ${nameOf(cluster)} is not healthy (${phase || "unknown phase"}, ${ready}/${instances ?? "?"} ready).`,
        evidence: [
          status.phaseReason ? `phase reason: ${oneLine(status.phaseReason)}` : undefined,
          status.currentPrimary
            ? `current primary ${status.currentPrimary}, target primary ${status.targetPrimary ?? "?"}`
            : undefined,
          ...notReadyConditions.map(
            (condition: Json) => `${condition.type}=False ${condition.reason ?? ""}: ${oneLine(condition.message)}`,
          ),
        ].filter((line): line is string => Boolean(line)),
        nextStep: `kubectl cnpg status ${nameOf(cluster)} -n ${cluster.metadata?.namespace} (read-only), or kubectl describe cluster.postgresql.cnpg.io ${nameOf(cluster)}`,
      },
    ];
  });

/**
 * Findings for the objects around a resource, most likely cause first.
 */
export const diagnose = (input: TroubleshootingInput): TroubleshootingFinding[] =>
  [
    ...crashFindings(input.pods),
    ...schedulingFindings(input),
    ...probeFindings(input),
    ...storageFindings(input),
    ...networkingFindings(input),
    ...autoscalingFindings(input),
    ...nodeFindings(input),
    ...cnpgFindings(input),
  ]
    .sort((left, right) => right.confidence - left.confidence)
    .slice(0, 12);

const confidenceLabel = { 1: "low", 2: "medium", 3: "high" } as const;

export const formatFindings = (findings: TroubleshootingFinding[]) =>
  findings.length
    ? findings
        .map((finding, index) =>
          [
            `${index + 1}. [${finding.category}, ${confidenceLabel[finding.confidence]} confidence] ${finding.summary}`,
            ...finding.evidence.map((line) => `   - evidence: ${line}`),
            `   - read-only check: ${finding.nextStep}`,
          ].join("\n"),
        )
        .join("\n")
    : "ProLens' heuristics found no known failure pattern (crash, image, scheduling, probe, storage, networking, autoscaling, node or CloudNativePG). Treat the cause as open.";

/** Labels of a workload's pods: its selector, or a pod's own labels. */
export const podSelectorOf = (manifest: Json | undefined): Record<string, string> | undefined => {
  if (!manifest) {
    return undefined;
  }

  if (manifest.kind === "Pod") {
    return undefined;
  }

  if (manifest.kind === "CronJob") {
    return parsePodSelector(manifest.spec?.jobTemplate?.spec?.selector?.matchLabels);
  }

  if (manifest.kind === "Service") {
    return parsePodSelector(manifest.spec?.selector);
  }

  return (
    manifest.spec?.selector?.matchLabels ??
    (manifest.kind === "ReplicationController" ? manifest.spec?.selector : undefined)
  );
};

export const labelSelectorString = (selector: Record<string, string>) =>
  Object.entries(selector)
    .map(([key, value]) => `${key}=${value}`)
    .join(",");

/**
 * The rollout history of a Deployment or Argo Rollout from its ReplicaSets,
 * or of a StatefulSet or DaemonSet from its ControllerRevisions, newest first:
 * revision, age, replicas and images, and what changed between revisions.
 */
export const formatRolloutHistory = (replicaSets: Json[], limit = 6) => {
  const revisions = replicaSets
    .map((replicaSet) => ({
      name: nameOf(replicaSet),
      revision: Number(
        replicaSet.metadata?.annotations?.["deployment.kubernetes.io/revision"] ??
          replicaSet.metadata?.annotations?.["rollout.argoproj.io/revision"] ??
          replicaSet.revision ??
          0,
      ),
      created: String(replicaSet.metadata?.creationTimestamp ?? ""),
      replicas: replicaSet.status?.replicas ?? 0,
      ready: replicaSet.status?.readyReplicas ?? 0,
      images: (
        replicaSet.spec?.template?.spec?.containers ??
        replicaSet.data?.spec?.template?.spec?.containers ??
        []
      ).map((container: Json) => `${container.name}=${container.image}`) as string[],
      cause: replicaSet.metadata?.annotations?.["kubernetes.io/change-cause"] as string | undefined,
    }))
    .sort((left, right) => right.revision - left.revision || right.created.localeCompare(left.created))
    .slice(0, limit);

  return revisions
    .map((revision, index) => {
      const older = revisions[index + 1];
      const changed = older ? revision.images.filter((image) => !older.images.includes(image)) : [];

      return [
        `revision ${revision.revision || "?"} ${revision.name} created ${revision.created || "?"}${revision.replicas || revision.ready ? `: ${revision.ready}/${revision.replicas} ready` : ""}`,
        `  images: ${revision.images.join(", ") || "?"}`,
        changed.length ? `  changed from previous revision: ${changed.join(", ")}` : undefined,
        older && !changed.length ? "  same images as the previous revision (configuration-only change)" : undefined,
        revision.cause ? `  change-cause: ${oneLine(revision.cause)}` : undefined,
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n");
};

/** min, average, max and last value of a Prometheus range series. */
export const summarizeSeries = (values: [number, string][]) => {
  const numbers = values.map(([, value]) => Number(value)).filter((value) => Number.isFinite(value));

  if (!numbers.length) {
    return undefined;
  }

  return {
    min: Math.min(...numbers),
    max: Math.max(...numbers),
    avg: numbers.reduce((sum, value) => sum + value, 0) / numbers.length,
    last: numbers[numbers.length - 1],
  };
};
