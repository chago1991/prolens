/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { createHash } from "node:crypto";
import {
  contextNameOf,
  eksKubeconfig,
  gkeKubeconfig,
  kubeconfigFileNameOf,
  renameKubeconfigContext,
} from "../common/cloud-clusters";

import type { CloudCluster, ImportCloudClustersResponse } from "../common/cloud-clusters";
import type { RunCli } from "./discover";

export interface ImportDependencies {
  findExecutable: (command: string) => Promise<string | undefined>;
  run: RunCli;
  parseYaml: (text: string) => unknown;
  /** Writes the file readable by the user only. */
  writeFile: (filePath: string, content: string) => Promise<void>;
  filePathOf: (fileName: string) => string;
}

/** The catalog id the kubeconfig sync derives for a context of a file. */
export const clusterIdOf = (filePath: string, contextName: string) =>
  createHash("md5").update(`${filePath}:${contextName}`).digest("hex");

/**
 * Writes one kubeconfig per cluster into ProLens' kubeconfig directory, which
 * the catalog syncs. The user's own `~/.kube/config` is not touched.
 */
export const importCloudClusters = async (
  clusters: CloudCluster[],
  { findExecutable, run, parseYaml, writeFile, filePathOf }: ImportDependencies,
): Promise<ImportCloudClustersResponse> => {
  const response: ImportCloudClustersResponse = { imported: [], errors: [] };

  for (const cluster of clusters) {
    const contextName = contextNameOf(cluster);

    try {
      let config: unknown;

      switch (cluster.provider) {
        case "eks":
          config = eksKubeconfig(cluster, (await findExecutable("aws")) ?? "aws");
          break;
        case "gke":
          config = gkeKubeconfig(cluster, (await findExecutable("gke-gcloud-auth-plugin")) ?? "gke-gcloud-auth-plugin");
          break;
        case "aks": {
          const az = await findExecutable("az");

          if (!az) {
            throw new Error("The az CLI was not found");
          }

          // `--file -` prints the kubeconfig instead of merging it into ~/.kube/config.
          const text = await run(az, [
            "aks",
            "get-credentials",
            "--subscription",
            cluster.account,
            "--resource-group",
            cluster.location,
            "--name",
            cluster.name,
            "--file",
            "-",
          ]);

          config = renameKubeconfigContext(parseYaml(text) as Record<string, any>, contextName);
          break;
        }
      }

      const filePath = filePathOf(kubeconfigFileNameOf(cluster));

      await writeFile(filePath, `${JSON.stringify(config, null, 2)}\n`);
      response.imported.push({ contextName, clusterId: clusterIdOf(filePath, contextName) });
    } catch (error) {
      response.errors.push({ contextName, error: error instanceof Error ? error.message : String(error) });
    }
  }

  return response;
};
