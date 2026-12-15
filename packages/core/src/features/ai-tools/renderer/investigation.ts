/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { isWithinTimeRange } from "../common/ask-ai-request";
import { diagnose, labelSelectorString, podSelectorOf, selectorMatches } from "../common/troubleshooting";

import type { AiResourceRef, AiTimeRange, AskAiTarget } from "../common/ask-ai-request";
import type { EventLike, TroubleshootingFinding, TroubleshootingInput } from "../common/troubleshooting";
import type { AiKubeReader } from "./ai-kube-reader.injectable";

type Json = Record<string, any>;

/** How much of the cluster one investigation reads, at most. */
export const investigationLimits = {
  pods: 50,
  events: 80,
  claims: 10,
  services: 10,
  nodes: 5,
};

const pluralOf: Record<string, string> = {
  Pod: "pods",
  Deployment: "deployments",
  StatefulSet: "statefulsets",
  DaemonSet: "daemonsets",
  ReplicaSet: "replicasets",
  Job: "jobs",
  CronJob: "cronjobs",
  Service: "services",
  HorizontalPodAutoscaler: "horizontalpodautoscalers",
  PersistentVolumeClaim: "persistentvolumeclaims",
  ReplicationController: "replicationcontrollers",
  Rollout: "rollouts",
  Cluster: "clusters",
};

export const investigatedKinds = Object.keys(pluralOf);

export const objectPath = (apiVersion: string, kind: string, namespace: string | undefined, name: string) => {
  const plural = pluralOf[kind] ?? `${kind.toLowerCase()}s`;
  const base = apiVersion.includes("/") ? `/apis/${apiVersion}` : `/api/${apiVersion}`;

  return `${base}${namespace ? `/namespaces/${encodeURIComponent(namespace)}` : ""}/${plural}/${encodeURIComponent(name)}`;
};

export const isInvestigable = (target: AskAiTarget) =>
  target.type === "logs" ||
  (target.type === "resource" &&
    investigatedKinds.includes(target.resource.kind) &&
    (target.resource.kind !== "Cluster" || target.resource.apiVersion.startsWith("postgresql.cnpg.io/")));

export interface Investigation extends TroubleshootingInput {
  ref: AiResourceRef;
  manifest?: Json;
  /** The Deployment, StatefulSet, DaemonSet or Rollout the pods belong to. */
  workload?: Json;
  findings: TroubleshootingFinding[];
}

const refOf = (target: AskAiTarget): AiResourceRef | undefined => {
  if (target.type === "logs") return target.pod;
  if (target.type === "resource") return target.resource;

  return undefined;
};

const nameOf = (object: Json | undefined) => String(object?.metadata?.name ?? "");

/** Follows owner references up to the top-level workload: Pod → ReplicaSet → Deployment. */
const ownerWorkloadOf = async (reader: AiKubeReader, object: Json | undefined, namespace: string) => {
  let current = object;

  for (let depth = 0; depth < 3 && current; depth++) {
    const owner = (current.metadata?.ownerReferences ?? []).find((reference: Json) => reference.controller);

    if (!owner) {
      return current === object ? undefined : current;
    }

    const next = await reader.get(objectPath(owner.apiVersion, owner.kind, namespace, owner.name));

    if (!next) {
      return current === object ? undefined : current;
    }

    current = next;
  }

  return current === object ? undefined : current;
};

const podsOf = async (reader: AiKubeReader, manifest: Json | undefined, ref: AiResourceRef, namespace: string) => {
  const podsPath = `/api/v1/namespaces/${encodeURIComponent(namespace)}/pods`;

  if (ref.kind === "Pod") {
    return manifest ? [manifest] : [];
  }

  if (ref.kind === "PersistentVolumeClaim") {
    const pods = await reader.list(podsPath, { limit: 500 });

    return pods
      .filter((pod) =>
        (pod.spec?.volumes ?? []).some((volume: Json) => volume.persistentVolumeClaim?.claimName === ref.name),
      )
      .slice(0, investigationLimits.pods);
  }

  if (ref.kind === "Cluster") {
    return reader.list(podsPath, { labelSelector: `cnpg.io/cluster=${ref.name}`, limit: investigationLimits.pods });
  }

  const selector = podSelectorOf(manifest);

  if (!selector || !Object.keys(selector).length) {
    return [];
  }

  return reader.list(podsPath, { labelSelector: labelSelectorString(selector), limit: investigationLimits.pods });
};

const timeOf = (event: EventLike) =>
  event.lastTimestamp ?? event.eventTime ?? event.firstTimestamp ?? event.metadata?.creationTimestamp;

/**
 * Reads what surrounds a resource, read-only and bounded, and runs the
 * troubleshooting heuristics over it. Every read goes through the cached
 * `AiKubeReader`, so the context sources of one question share them.
 */
export const investigate = async (
  reader: AiKubeReader,
  target: AskAiTarget,
  timeRange: AiTimeRange,
): Promise<Investigation | undefined> => {
  const ref = refOf(target);

  if (!ref) {
    return undefined;
  }

  const namespace = ref.namespace ?? "default";
  const ns = encodeURIComponent(namespace);
  const manifest =
    ((target.type === "resource" ? target.manifest : undefined) as Json | undefined) ??
    (await reader.get(objectPath(ref.apiVersion, ref.kind, namespace, ref.name)));
  let scaleTarget = manifest;

  if (ref.kind === "HorizontalPodAutoscaler" && manifest?.spec?.scaleTargetRef) {
    const { apiVersion, kind, name } = manifest.spec.scaleTargetRef;

    scaleTarget = await reader.get(objectPath(apiVersion ?? "apps/v1", kind, namespace, name));
  }

  const pods = (
    await podsOf(
      reader,
      scaleTarget,
      ref.kind === "HorizontalPodAutoscaler" ? { ...ref, kind: scaleTarget?.kind ?? "" } : ref,
      namespace,
    )
  ).slice(0, investigationLimits.pods);
  const workload =
    ref.kind === "HorizontalPodAutoscaler"
      ? scaleTarget
      : ["Deployment", "StatefulSet", "DaemonSet", "Rollout"].includes(ref.kind)
        ? manifest
        : await ownerWorkloadOf(reader, ref.kind === "Pod" ? manifest : pods[0], namespace);

  const claimNames = [
    ...new Set([
      ...(ref.kind === "PersistentVolumeClaim" ? [ref.name] : []),
      ...pods.flatMap((pod) =>
        (pod.spec?.volumes ?? [])
          .map((volume: Json) => volume.persistentVolumeClaim?.claimName as string | undefined)
          .filter(Boolean),
      ),
    ]),
  ].slice(0, investigationLimits.claims) as string[];

  const [allEvents, allServices, allHpas, pvcResults, nodeResults, cnpgResult] = await Promise.all([
    reader.list<EventLike>(`/api/v1/namespaces/${ns}/events`, { limit: 500 }),
    reader.list(`/api/v1/namespaces/${ns}/services`),
    reader.list(`/apis/autoscaling/v2/namespaces/${ns}/horizontalpodautoscalers`),
    Promise.all(
      claimNames.map((claim) =>
        reader.get(`/api/v1/namespaces/${ns}/persistentvolumeclaims/${encodeURIComponent(claim)}`),
      ),
    ),
    Promise.all(
      [...new Set(pods.map((pod) => pod.spec?.nodeName).filter(Boolean))]
        .slice(0, investigationLimits.nodes)
        .map((node) => reader.get(`/api/v1/nodes/${encodeURIComponent(node)}`)),
    ),
    (async () => {
      const clusterName =
        ref.kind === "Cluster"
          ? ref.name
          : (pods.find((pod) => pod.metadata?.labels?.["cnpg.io/cluster"])?.metadata?.labels["cnpg.io/cluster"] as
              | string
              | undefined);

      return clusterName
        ? reader.get(`/apis/postgresql.cnpg.io/v1/namespaces/${ns}/clusters/${encodeURIComponent(clusterName)}`)
        : undefined;
    })(),
  ]);

  const services = allServices
    .filter((service) =>
      ref.kind === "Service"
        ? nameOf(service) === ref.name
        : pods.some((pod) => selectorMatches(service.spec?.selector, pod.metadata?.labels)),
    )
    .slice(0, investigationLimits.services);
  const serviceStates = await Promise.all(
    services.map(async (service) => {
      const endpoints = await reader.get(`/api/v1/namespaces/${ns}/endpoints/${encodeURIComponent(nameOf(service))}`);
      const subsets: Json[] = endpoints?.subsets ?? [];

      return {
        service,
        readyEndpoints: subsets.reduce((sum, subset) => sum + (subset.addresses?.length ?? 0), 0),
        notReadyEndpoints: subsets.reduce((sum, subset) => sum + (subset.notReadyAddresses?.length ?? 0), 0),
      };
    }),
  );
  const hpas = allHpas.filter((hpa) =>
    ref.kind === "HorizontalPodAutoscaler"
      ? nameOf(hpa) === ref.name
      : Boolean(workload) &&
        hpa.spec?.scaleTargetRef?.kind === workload?.kind &&
        hpa.spec?.scaleTargetRef?.name === nameOf(workload),
  );
  const pvcs = pvcResults.filter((pvc): pvc is Json => Boolean(pvc));
  const nodes = nodeResults.filter((node): node is Json => Boolean(node));
  const cnpgClusters = cnpgResult ? [cnpgResult] : [];

  const related = new Set([
    ref.name,
    nameOf(workload),
    ...pods.map(nameOf),
    ...pvcs.map(nameOf),
    ...services.map(nameOf),
    ...hpas.map(nameOf),
    ...cnpgClusters.map(nameOf),
    // ReplicaSets of a Deployment are named after it.
    ...allEvents
      .map((event) => event.involvedObject?.name ?? "")
      .filter((name) => workload && name.startsWith(`${nameOf(workload)}-`)),
  ]);
  const events = allEvents
    .filter((event) => related.has(event.involvedObject?.name ?? ""))
    .filter((event) => isWithinTimeRange(timeOf(event), timeRange.seconds))
    .sort((left, right) => String(timeOf(right) ?? "").localeCompare(String(timeOf(left) ?? "")))
    .slice(0, investigationLimits.events);

  const input: TroubleshootingInput = {
    namespace,
    pods,
    events,
    pvcs,
    services: serviceStates,
    hpas,
    nodes,
    cnpgClusters,
  };

  return { ...input, ref, manifest, workload, findings: diagnose(input) };
};

const referencedConfigOf = (pods: Json[]) => {
  const configMaps = new Set<string>();
  const secrets = new Set<string>();

  for (const pod of pods.slice(0, 5)) {
    const spec = pod.spec ?? {};

    for (const volume of spec.volumes ?? []) {
      if (volume.configMap?.name) configMaps.add(volume.configMap.name);
      if (volume.secret?.secretName) secrets.add(volume.secret.secretName);

      for (const source of volume.projected?.sources ?? []) {
        if (source.configMap?.name) configMaps.add(source.configMap.name);
        if (source.secret?.name) secrets.add(source.secret.name);
      }
    }

    for (const container of [...(spec.initContainers ?? []), ...(spec.containers ?? [])]) {
      for (const from of container.envFrom ?? []) {
        if (from.configMapRef?.name) configMaps.add(from.configMapRef.name);
        if (from.secretRef?.name) secrets.add(from.secretRef.name);
      }

      for (const env of container.env ?? []) {
        if (env.valueFrom?.configMapKeyRef?.name) configMaps.add(env.valueFrom.configMapKeyRef.name);
        if (env.valueFrom?.secretKeyRef?.name) secrets.add(env.valueFrom.secretKeyRef.name);
      }
    }

    for (const pullSecret of spec.imagePullSecrets ?? []) {
      if (pullSecret.name) secrets.add(pullSecret.name);
    }
  }

  return { configMaps: [...configMaps], secrets: [...secrets] };
};

/** The dependency map of an investigation as prompt text; names and states only, never data. */
export const formatDependencies = (investigation: Investigation) => {
  const { pods, pvcs = [], services = [], hpas = [], nodes = [], cnpgClusters = [], workload } = investigation;
  const lines: string[] = [];

  if (workload && nameOf(workload) !== investigation.ref.name) {
    lines.push(`Owner workload: ${workload.kind} ${nameOf(workload)}`);
  }

  lines.push(`Pods (${pods.length}${pods.length >= investigationLimits.pods ? "+" : ""}):`);

  for (const pod of pods.slice(0, 10)) {
    const statuses: Json[] = pod.status?.containerStatuses ?? [];
    const restarts = statuses.reduce((sum, status) => sum + (status.restartCount ?? 0), 0);
    const ready = statuses.filter((status) => status.ready).length;

    lines.push(
      `- ${nameOf(pod)}: ${pod.status?.phase ?? "?"}, ${ready}/${statuses.length || (pod.spec?.containers ?? []).length} ready, restarts ${restarts}, node ${pod.spec?.nodeName ?? "(not scheduled)"}`,
    );
  }

  for (const { service, readyEndpoints, notReadyEndpoints } of services) {
    lines.push(
      `Service ${nameOf(service)} (${service.spec?.type ?? "ClusterIP"}): ${readyEndpoints} ready / ${notReadyEndpoints} not-ready endpoints`,
    );
  }

  for (const pvc of pvcs) {
    lines.push(
      `PersistentVolumeClaim ${nameOf(pvc)}: ${pvc.status?.phase ?? "?"}, ${pvc.status?.capacity?.storage ?? pvc.spec?.resources?.requests?.storage ?? "?"}, storageClass ${pvc.spec?.storageClassName ?? "(default)"}, access ${(pvc.spec?.accessModes ?? []).join(",")}`,
    );
  }

  for (const hpa of hpas) {
    const metrics = (hpa.status?.currentMetrics ?? [])
      .map((metric: Json) => {
        const resource = metric.resource ?? metric.containerResource;

        return resource
          ? `${resource.name} ${resource.current?.averageUtilization ?? resource.current?.averageValue ?? "?"}${resource.current?.averageUtilization !== undefined ? "%" : ""}`
          : metric.type;
      })
      .join(", ");

    lines.push(
      `HorizontalPodAutoscaler ${nameOf(hpa)}: ${hpa.status?.currentReplicas ?? "?"} replicas (min ${hpa.spec?.minReplicas ?? 1}, max ${hpa.spec?.maxReplicas}, desired ${hpa.status?.desiredReplicas ?? "?"})${metrics ? `, current ${metrics}` : ""}`,
    );
  }

  for (const node of nodes) {
    const ready = (node.status?.conditions ?? []).find((condition: Json) => condition.type === "Ready");
    const taints = (node.spec?.taints ?? []).map((taint: Json) => `${taint.key}:${taint.effect}`);

    lines.push(
      `Node ${nameOf(node)}: Ready=${ready?.status ?? "?"}${node.spec?.unschedulable ? ", cordoned" : ""}${taints.length ? `, taints ${taints.join(", ")}` : ""}`,
    );
  }

  for (const cluster of cnpgClusters) {
    lines.push(
      `CloudNativePG Cluster ${nameOf(cluster)}: ${cluster.status?.phase ?? "?"}, ${cluster.status?.readyInstances ?? 0}/${cluster.spec?.instances ?? "?"} ready, primary ${cluster.status?.currentPrimary ?? "?"}`,
    );
  }

  const { configMaps, secrets } = referencedConfigOf(pods);

  if (configMaps.length) {
    lines.push(`Referenced ConfigMaps (names only): ${configMaps.join(", ")}`);
  }

  if (secrets.length) {
    lines.push(`Referenced Secrets (names only, contents never read): ${secrets.join(", ")}`);
  }

  return lines.join("\n");
};
