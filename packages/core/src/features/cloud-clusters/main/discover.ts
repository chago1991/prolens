/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { cloudProviders, parseAksClusters, parseEksCluster, parseGkeClusters } from "../common/cloud-clusters";

import type {
  CloudAccountResult,
  CloudCliStatus,
  CloudProvider,
  DiscoverCloudClustersRequest,
  DiscoverCloudClustersResponse,
} from "../common/cloud-clusters";

/** Runs a CLI without a shell and returns its standard output. */
export type RunCli = (command: string, args: string[]) => Promise<string>;

export interface DiscoverDependencies {
  findExecutable: (command: string) => Promise<string | undefined>;
  run: RunCli;
}

export const maxAccounts = 20;
const concurrency = 4;

/** Maps with at most `limit` calls in flight. */
export const mapLimited = async <T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> => {
  const results: R[] = new Array(items.length);
  let next = 0;

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;

        results[index] = await fn(items[index]);
      }
    }),
  );

  return results;
};

const errorText = (error: unknown) => {
  const text = error instanceof Error ? error.message : String(error);

  // The CLIs print a whole help text on some errors; the first lines say what went wrong.
  return text.split("\n").slice(0, 4).join(" ").trim();
};

const lines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

const discoverEks = async (aws: string, run: RunCli, regions: string[] | undefined): Promise<CloudAccountResult[]> => {
  const profiles = lines(await run(aws, ["configure", "list-profiles"])).slice(0, maxAccounts);

  return mapLimited(profiles.length ? profiles : ["default"], concurrency, async (profile) => {
    try {
      const profileRegions = regions?.length
        ? regions
        : [
            (await run(aws, ["configure", "get", "region", "--profile", profile]).catch(() => "")).trim() ||
              "us-east-1",
          ];
      const clusters = [];

      for (const region of profileRegions) {
        const listed = JSON.parse(
          await run(aws, ["eks", "list-clusters", "--profile", profile, "--region", region, "--output", "json"]),
        );

        for (const name of (listed.clusters ?? []) as string[]) {
          const described = JSON.parse(
            await run(aws, [
              "eks",
              "describe-cluster",
              "--name",
              name,
              "--profile",
              profile,
              "--region",
              region,
              "--output",
              "json",
            ]),
          );

          clusters.push(parseEksCluster(described, profile, region));
        }
      }

      return { provider: "eks" as const, account: profile, clusters };
    } catch (error) {
      return { provider: "eks" as const, account: profile, clusters: [], error: errorText(error) };
    }
  });
};

const discoverAks = async (az: string, run: RunCli): Promise<CloudAccountResult[]> => {
  const subscriptions = (JSON.parse(await run(az, ["account", "list", "--output", "json"])) as Record<string, any>[])
    .filter((subscription) => subscription.state === "Enabled")
    .slice(0, maxAccounts);

  return mapLimited(subscriptions, concurrency, async (subscription) => {
    try {
      const clusters = JSON.parse(
        await run(az, ["aks", "list", "--subscription", subscription.id, "--output", "json"]),
      ) as Record<string, any>[];

      return {
        provider: "aks" as const,
        account: subscription.name ?? subscription.id,
        clusters: parseAksClusters(clusters, subscription.id, subscription.name),
      };
    } catch (error) {
      return {
        provider: "aks" as const,
        account: subscription.name ?? subscription.id,
        clusters: [],
        error: errorText(error),
      };
    }
  });
};

const discoverGke = async (
  gcloud: string,
  run: RunCli,
  projects: string[] | undefined,
): Promise<CloudAccountResult[]> => {
  const selected = projects?.length
    ? projects
    : [(await run(gcloud, ["config", "get-value", "project"]).catch(() => "")).trim()].filter(Boolean);

  if (!selected.length) {
    return [
      {
        provider: "gke",
        account: "(none)",
        clusters: [],
        error: "No GCP project: name one, or run gcloud config set project <id>.",
      },
    ];
  }

  return mapLimited(selected.slice(0, maxAccounts), concurrency, async (project) => {
    try {
      const clusters = JSON.parse(
        await run(gcloud, ["container", "clusters", "list", "--project", project, "--format", "json"]),
      ) as Record<string, any>[];

      return { provider: "gke" as const, account: project, clusters: parseGkeClusters(clusters, project) };
    } catch (error) {
      return { provider: "gke" as const, account: project, clusters: [], error: errorText(error) };
    }
  });
};

/**
 * Lists the managed clusters of every account the user's CLIs are signed in
 * to. Read-only: list and describe calls only.
 */
export const discoverCloudClusters = async (
  request: DiscoverCloudClustersRequest,
  { findExecutable, run }: DiscoverDependencies,
): Promise<DiscoverCloudClustersResponse> => {
  const clis: CloudCliStatus[] = await Promise.all(
    cloudProviders
      .filter((provider) => request.providers.includes(provider.id))
      .map(async (provider) => {
        const path = await findExecutable(provider.cli);

        return { provider: provider.id, available: Boolean(path), ...(path ? { path } : {}) };
      }),
  );
  const pathOf = (provider: CloudProvider) => clis.find((cli) => cli.provider === provider)?.path;

  const results = await Promise.all(
    clis.map(async ({ provider }): Promise<CloudAccountResult[]> => {
      const cli = pathOf(provider);
      const info = cloudProviders.find((entry) => entry.id === provider);

      if (!cli) {
        return [
          {
            provider,
            account: "-",
            clusters: [],
            error: `The ${info?.cli} CLI was not found. Install it and sign in, then search again.`,
          },
        ];
      }

      try {
        switch (provider) {
          case "eks":
            return await discoverEks(cli, run, request.awsRegions);
          case "aks":
            return await discoverAks(cli, run);
          case "gke":
            return await discoverGke(cli, run, request.gcpProjects);
        }
      } catch (error) {
        return [{ provider, account: "-", clusters: [], error: errorText(error) }];
      }
    }),
  );

  return { clis, results: results.flat() };
};
