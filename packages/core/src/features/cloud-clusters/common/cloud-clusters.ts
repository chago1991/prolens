/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { RequestChannel } from "@freelensapp/messaging";

/**
 * Discovery of managed clusters in the clouds the user is already signed in
 * to, through their own CLIs (aws, az, gcloud). ProLens only lists and
 * describes clusters; it never creates, changes or deletes cloud resources.
 * The kubeconfigs it writes authenticate through exec plugins
 * (`aws eks get-token`, `gke-gcloud-auth-plugin`, `kubelogin`), so no token
 * is stored.
 */
export type CloudProvider = "eks" | "aks" | "gke";

export const cloudProviders: {
  id: CloudProvider;
  name: string;
  cli: string;
  accountLabel: string;
  locationLabel: string;
}[] = [
  { id: "eks", name: "Amazon EKS", cli: "aws", accountLabel: "Profile", locationLabel: "Region" },
  { id: "aks", name: "Azure AKS", cli: "az", accountLabel: "Subscription", locationLabel: "Resource group" },
  { id: "gke", name: "Google GKE", cli: "gcloud", accountLabel: "Project", locationLabel: "Location" },
];

export interface CloudCluster {
  provider: CloudProvider;
  name: string;
  /** AWS profile, Azure subscription id or GCP project. */
  account: string;
  /** Display name of the account, e.g. the subscription's name. */
  accountName?: string;
  /** AWS region, Azure resource group or GKE location. */
  location: string;
  /** Azure region, shown only. */
  region?: string;
  version?: string;
  status?: string;
  endpoint?: string;
  /** The cluster's public CA certificate, base64; not a secret. */
  certificateAuthorityData?: string;
}

export interface CloudAccountResult {
  provider: CloudProvider;
  account: string;
  error?: string;
  clusters: CloudCluster[];
}

export interface CloudCliStatus {
  provider: CloudProvider;
  available: boolean;
  path?: string;
}

export interface DiscoverCloudClustersRequest {
  providers: CloudProvider[];
  /** AWS regions to search; each profile's configured region when empty. */
  awsRegions?: string[];
  /** GCP projects to search; the active gcloud project when empty. */
  gcpProjects?: string[];
}

export interface DiscoverCloudClustersResponse {
  clis: CloudCliStatus[];
  results: CloudAccountResult[];
}

export const discoverCloudClustersChannel: RequestChannel<DiscoverCloudClustersRequest, DiscoverCloudClustersResponse> =
  {
    id: "discover-cloud-clusters",
  };

export interface ImportedCloudCluster {
  contextName: string;
  /** The catalog id the kubeconfig sync gives this context. */
  clusterId: string;
}

export interface ImportCloudClustersResponse {
  imported: ImportedCloudCluster[];
  errors: { contextName: string; error: string }[];
}

export const importCloudClustersChannel: RequestChannel<CloudCluster[], ImportCloudClustersResponse> = {
  id: "import-cloud-clusters",
};

/** The context name of a cluster: provider, account, location and name, so the same name in two accounts stays apart. */
export const contextNameOf = (cluster: CloudCluster) =>
  `${cluster.provider}:${cluster.accountName ?? cluster.account}:${cluster.location}:${cluster.name}`;

/** The file a cluster's kubeconfig is written to: stable, so importing again replaces it. */
export const kubeconfigFileNameOf = (cluster: CloudCluster) =>
  `cloud-${cluster.provider}-${`${cluster.account}-${cluster.location}-${cluster.name}`.replace(/[^A-Za-z0-9._-]+/g, "_")}.yaml`;

export const cloudClusterKey = (cluster: CloudCluster) =>
  `${cluster.provider}|${cluster.account}|${cluster.location}|${cluster.name}`;

interface ExecConfig {
  command: string;
  args?: string[];
  env?: { name: string; value: string }[];
  installHint?: string;
  provideClusterInfo?: boolean;
}

const kubeconfigWithExec = (
  contextName: string,
  server: string,
  certificateAuthorityData: string | undefined,
  exec: ExecConfig,
) => ({
  apiVersion: "v1",
  kind: "Config",
  clusters: [
    {
      name: contextName,
      cluster: {
        server,
        ...(certificateAuthorityData ? { "certificate-authority-data": certificateAuthorityData } : {}),
      },
    },
  ],
  users: [
    {
      name: contextName,
      user: {
        exec: {
          apiVersion: "client.authentication.k8s.io/v1beta1",
          interactiveMode: "IfAvailable",
          ...exec,
        },
      },
    },
  ],
  contexts: [{ name: contextName, context: { cluster: contextName, user: contextName } }],
  "current-context": contextName,
  preferences: {},
});

/**
 * The kubeconfig of an EKS cluster: the user's AWS profile signs a token with
 * `aws eks get-token`, as `aws eks update-kubeconfig` would set it up.
 */
export const eksKubeconfig = (cluster: CloudCluster, awsCommand = "aws") => {
  if (!cluster.endpoint) {
    throw new Error(`EKS cluster ${cluster.name} has no API endpoint yet (status ${cluster.status ?? "unknown"})`);
  }

  return kubeconfigWithExec(contextNameOf(cluster), cluster.endpoint, cluster.certificateAuthorityData, {
    command: awsCommand,
    args: ["eks", "get-token", "--cluster-name", cluster.name, "--region", cluster.location, "--output", "json"],
    ...(cluster.account && cluster.account !== "default"
      ? { env: [{ name: "AWS_PROFILE", value: cluster.account }] }
      : {}),
    installHint: "Install the AWS CLI v2 and sign in (aws sso login or aws configure).",
  });
};

/** The kubeconfig of a GKE cluster, authenticated by `gke-gcloud-auth-plugin`. */
export const gkeKubeconfig = (cluster: CloudCluster, pluginCommand = "gke-gcloud-auth-plugin") => {
  if (!cluster.endpoint) {
    throw new Error(`GKE cluster ${cluster.name} has no API endpoint yet (status ${cluster.status ?? "unknown"})`);
  }

  return kubeconfigWithExec(contextNameOf(cluster), `https://${cluster.endpoint}`, cluster.certificateAuthorityData, {
    command: pluginCommand,
    provideClusterInfo: true,
    installHint: "Install gke-gcloud-auth-plugin: gcloud components install gke-gcloud-auth-plugin",
  });
};

type Json = Record<string, any>;

/**
 * Renames the single context of the kubeconfig `az aks get-credentials`
 * prints, so it gets ProLens' context name; its user (usually `kubelogin`)
 * is kept as Azure wrote it.
 */
export const renameKubeconfigContext = (config: Json, contextName: string) => {
  const context = (config.contexts ?? [])[0];

  if (!context) {
    throw new Error("The kubeconfig from Azure has no context");
  }

  const cluster = (config.clusters ?? []).find((entry: Json) => entry.name === context.context?.cluster);
  const user = (config.users ?? []).find((entry: Json) => entry.name === context.context?.user);

  if (!cluster || !user) {
    throw new Error("The kubeconfig from Azure is incomplete");
  }

  return {
    apiVersion: "v1",
    kind: "Config",
    clusters: [{ ...cluster, name: contextName }],
    users: [{ ...user, name: contextName }],
    contexts: [{ name: contextName, context: { ...context.context, cluster: contextName, user: contextName } }],
    "current-context": contextName,
    preferences: {},
  };
};

/** Parsers of the CLIs' JSON output into `CloudCluster`s. */
export const parseEksCluster = (output: Json, profile: string, region: string): CloudCluster => {
  const cluster = output.cluster ?? output;

  return {
    provider: "eks",
    name: cluster.name,
    account: profile,
    location: region,
    version: cluster.version,
    status: cluster.status,
    endpoint: cluster.endpoint,
    certificateAuthorityData: cluster.certificateAuthority?.data,
  };
};

export const parseAksClusters = (output: Json[], subscriptionId: string, subscriptionName?: string): CloudCluster[] =>
  output.map((cluster) => ({
    provider: "aks",
    name: cluster.name,
    account: subscriptionId,
    accountName: subscriptionName,
    location: cluster.resourceGroup,
    region: cluster.location,
    version: cluster.currentKubernetesVersion ?? cluster.kubernetesVersion,
    status: cluster.powerState?.code ?? cluster.provisioningState,
    endpoint: cluster.fqdn ?? cluster.privateFqdn,
  }));

export const parseGkeClusters = (output: Json[], project: string): CloudCluster[] =>
  output.map((cluster) => ({
    provider: "gke",
    name: cluster.name,
    account: project,
    location: cluster.location ?? cluster.zone,
    version: cluster.currentMasterVersion,
    status: cluster.status,
    endpoint: cluster.privateClusterConfig?.enablePrivateEndpoint
      ? cluster.privateClusterConfig?.privateEndpoint
      : cluster.endpoint,
    certificateAuthorityData: cluster.masterAuth?.clusterCaCertificate,
  }));
