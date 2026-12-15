/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { contextNameOf, eksKubeconfig, gkeKubeconfig, renameKubeconfigContext } from "../common/cloud-clusters";
import { discoverCloudClusters, mapLimited } from "./discover";
import { clusterIdOf, importCloudClusters } from "./import";

import type { RunCli } from "./discover";

const mutatingVerbs = /\b(create|delete|update|put|set|apply|scale|start|stop|upgrade)\b/;

const fakeCli = (responses: Record<string, string>): { run: RunCli; calls: string[][] } => {
  const calls: string[][] = [];

  return {
    calls,
    run: async (command, args) => {
      calls.push([command, ...args]);
      const key = [command, ...args].join(" ");
      const match = Object.keys(responses).find((prefix) => key.startsWith(prefix));

      if (match === undefined) {
        throw new Error(`unexpected call: ${key}`);
      }

      return responses[match];
    },
  };
};

describe("discoverCloudClusters", () => {
  it("lists EKS, AKS and GKE clusters with read-only CLI calls", async () => {
    const { run, calls } = fakeCli({
      "aws configure list-profiles": "dev\nprod\n",
      "aws configure get region --profile dev": "eu-central-1\n",
      "aws configure get region --profile prod": "us-east-1\n",
      "aws eks list-clusters --profile dev": JSON.stringify({ clusters: ["api"] }),
      "aws eks list-clusters --profile prod": JSON.stringify({ clusters: [] }),
      "aws eks describe-cluster --name api --profile dev": JSON.stringify({
        cluster: {
          name: "api",
          version: "1.33",
          status: "ACTIVE",
          endpoint: "https://eks",
          certificateAuthority: { data: "Q0E=" },
        },
      }),
      "az account list": JSON.stringify([
        { id: "sub-1", name: "Payments", state: "Enabled" },
        { id: "sub-2", name: "Old", state: "Disabled" },
      ]),
      "az aks list --subscription sub-1": JSON.stringify([
        {
          name: "aks1",
          resourceGroup: "rg",
          location: "westeurope",
          currentKubernetesVersion: "1.32",
          powerState: { code: "Running" },
          fqdn: "aks1.hcp",
        },
      ]),
      "gcloud config get-value project": "my-project\n",
      "gcloud container clusters list --project my-project": JSON.stringify([
        {
          name: "gke1",
          location: "europe-west1",
          endpoint: "1.2.3.4",
          currentMasterVersion: "1.33",
          status: "RUNNING",
          masterAuth: { clusterCaCertificate: "Q0E=" },
        },
      ]),
    });

    const response = await discoverCloudClusters(
      { providers: ["eks", "aks", "gke"] },
      {
        findExecutable: async (command) => `/bin/${command}`,
        run: (command, args) => run(command.replace("/bin/", ""), args),
      },
    );
    const clusters = response.results.flatMap((result) => result.clusters);

    expect(clusters.map(contextNameOf)).toEqual([
      "eks:dev:eu-central-1:api",
      "aks:Payments:rg:aks1",
      "gke:my-project:europe-west1:gke1",
    ]);
    expect(response.results.every((result) => !result.error)).toBe(true);
    expect(calls.some((call) => call.join(" ").includes("sub-2"))).toBe(false);

    for (const call of calls) {
      expect(call.slice(1, 3).join(" ")).not.toMatch(mutatingVerbs);
    }
  });

  it("reports a missing CLI and per-account errors without failing the rest", async () => {
    const { run } = fakeCli({ "gcloud config get-value project": "" });
    const response = await discoverCloudClusters(
      { providers: ["eks", "gke"] },
      { findExecutable: async (command) => (command === "gcloud" ? "gcloud" : undefined), run },
    );

    expect(response.clis).toEqual([
      { provider: "eks", available: false },
      { provider: "gke", available: true, path: "gcloud" },
    ]);
    expect(response.results.map((result) => result.error)).toEqual([
      expect.stringContaining("aws CLI was not found"),
      expect.stringContaining("No GCP project"),
    ]);
  });
});

describe("kubeconfigs", () => {
  const eks = {
    provider: "eks" as const,
    name: "api",
    account: "dev",
    location: "eu-central-1",
    endpoint: "https://eks",
    certificateAuthorityData: "Q0E=",
  };

  it("authenticates EKS through aws eks get-token with the profile, storing no token", () => {
    const config = eksKubeconfig(eks, "/usr/local/bin/aws");

    expect(config.users[0].user.exec).toMatchObject({
      command: "/usr/local/bin/aws",
      args: ["eks", "get-token", "--cluster-name", "api", "--region", "eu-central-1", "--output", "json"],
      env: [{ name: "AWS_PROFILE", value: "dev" }],
    });
    expect(JSON.stringify(config)).not.toMatch(/token":|client-key-data/);
  });

  it("authenticates GKE through gke-gcloud-auth-plugin", () => {
    const config = gkeKubeconfig({ provider: "gke", name: "g", account: "p", location: "l", endpoint: "1.2.3.4" });

    expect(config.clusters[0].cluster.server).toBe("https://1.2.3.4");
    expect(config.users[0].user.exec.command).toBe("gke-gcloud-auth-plugin");
  });

  it("renames the context Azure prints", () => {
    const renamed = renameKubeconfigContext(
      {
        clusters: [{ name: "aks1", cluster: { server: "https://aks" } }],
        users: [{ name: "clusterUser_rg_aks1", user: { exec: { command: "kubelogin" } } }],
        contexts: [{ name: "aks1", context: { cluster: "aks1", user: "clusterUser_rg_aks1" } }],
      },
      "aks:Payments:rg:aks1",
    );

    expect(renamed["current-context"]).toBe("aks:Payments:rg:aks1");
    expect(renamed.users[0]).toEqual({ name: "aks:Payments:rg:aks1", user: { exec: { command: "kubelogin" } } });
  });

  it("imports into stable files and returns the catalog ids", async () => {
    const written = new Map<string, string>();
    const response = await importCloudClusters([eks, { ...eks, endpoint: undefined, name: "creating" }], {
      findExecutable: async () => undefined,
      run: async () => "",
      parseYaml: () => ({}),
      filePathOf: (fileName) => `/data/kubeconfigs/${fileName}`,
      writeFile: async (filePath, content) => void written.set(filePath, content),
    });

    expect([...written.keys()]).toEqual(["/data/kubeconfigs/cloud-eks-dev-eu-central-1-api.yaml"]);
    expect(response.imported).toEqual([
      {
        contextName: "eks:dev:eu-central-1:api",
        clusterId: clusterIdOf("/data/kubeconfigs/cloud-eks-dev-eu-central-1-api.yaml", "eks:dev:eu-central-1:api"),
      },
    ]);
    expect(response.errors[0].error).toContain("no API endpoint");
  });
});

describe("mapLimited", () => {
  it("keeps order and limits concurrency", async () => {
    let running = 0;
    let peak = 0;
    const result = await mapLimited([1, 2, 3, 4, 5], 2, async (value) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running--;

      return value * 2;
    });

    expect(result).toEqual([2, 4, 6, 8, 10]);
    expect(peak).toBe(2);
  });
});
