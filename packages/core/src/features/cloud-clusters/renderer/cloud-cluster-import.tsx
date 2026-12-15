/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Button } from "@freelensapp/button";
import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { showErrorNotificationInjectable, showSuccessNotificationInjectable } from "@freelensapp/notifications";
import { withInjectables } from "@ogre-tools/injectable-react";
import { useState } from "react";
import addHotbarInjectable from "../../hotbar/storage/common/add.injectable";
import findHotbarByNameInjectable from "../../hotbar/storage/common/find-by-name.injectable";
import {
  cloudClusterKey,
  cloudProviders,
  contextNameOf,
  discoverCloudClustersChannel,
  importCloudClustersChannel,
} from "../common/cloud-clusters";
import styles from "./cloud-cluster-import.module.scss";
import { cloudHotbarName, pinToCloudHotbar } from "./pin-to-cloud-hotbar";

import type { RequestFromChannel } from "@freelensapp/messaging";
import type { ShowNotification } from "@freelensapp/notifications";

import type { AddHotbar } from "../../hotbar/storage/common/add.injectable";
import type { FindHotbarByName } from "../../hotbar/storage/common/find-by-name.injectable";
import type { CloudAccountResult, CloudCluster, CloudProvider } from "../common/cloud-clusters";

interface Dependencies {
  requestFromChannel: RequestFromChannel;
  findHotbarByName: FindHotbarByName;
  addHotbar: AddHotbar;
  showSuccessNotification: ShowNotification;
  showErrorNotification: ShowNotification;
}

const splitList = (text: string) =>
  text
    .split(/[\s,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);

const NonInjectedCloudClusterImport = (dependencies: Dependencies) => {
  const { requestFromChannel, showSuccessNotification, showErrorNotification } = dependencies;
  const [providers, setProviders] = useState<CloudProvider[]>(["eks", "aks", "gke"]);
  const [awsRegions, setAwsRegions] = useState("");
  const [gcpProjects, setGcpProjects] = useState("");
  const [results, setResults] = useState<CloudAccountResult[]>();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pin, setPin] = useState(true);
  const [busy, setBusy] = useState<"discover" | "import">();

  const clusters = (results ?? []).flatMap((result) => result.clusters);
  const errors = (results ?? []).filter((result) => result.error);

  const discover = async () => {
    setBusy("discover");
    setSelected(new Set());

    try {
      const response = await requestFromChannel(discoverCloudClustersChannel, {
        providers,
        awsRegions: splitList(awsRegions),
        gcpProjects: splitList(gcpProjects),
      });

      setResults(response.results);
    } catch (error) {
      showErrorNotification(`Cloud discovery failed: ${String(error)}`);
    } finally {
      setBusy(undefined);
    }
  };

  const importSelected = async () => {
    const chosen = clusters.filter((cluster) => selected.has(cloudClusterKey(cluster)));

    setBusy("import");

    try {
      const response = await requestFromChannel(importCloudClustersChannel, chosen);
      const overflow = pin && response.imported.length ? pinToCloudHotbar(response.imported, dependencies) : 0;

      if (response.imported.length) {
        showSuccessNotification(
          `Added ${response.imported.length} cluster(s) to the catalog${pin ? ` and the "${cloudHotbarName}" hotbar` : ""}.${overflow ? ` ${overflow} did not fit on the hotbar.` : ""}`,
        );
      }

      for (const failure of response.errors) {
        showErrorNotification(`${failure.contextName}: ${failure.error}`);
      }
    } catch (error) {
      showErrorNotification(`Import failed: ${String(error)}`);
    } finally {
      setBusy(undefined);
    }
  };

  const toggle = (cluster: CloudCluster, on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);

      if (on) {
        next.add(cloudClusterKey(cluster));
      } else {
        next.delete(cloudClusterKey(cluster));
      }

      return next;
    });

  return (
    <section className={styles.cloud} data-testid="cloud-cluster-import">
      <h2>Add Clusters from Cloud Accounts</h2>
      <p className={styles.muted}>
        ProLens lists the EKS, AKS and GKE clusters your signed-in <code>aws</code>, <code>az</code> and{" "}
        <code>gcloud</code> CLIs can see. It only reads cloud accounts. Each cluster gets its own kubeconfig that signs
        in through the provider's exec plugin, so no token is stored; <code>~/.kube/config</code> is not changed.
      </p>

      <div className={styles.row} role="group" aria-label="Cloud providers">
        {cloudProviders.map((provider) => (
          <label key={provider.id}>
            <input
              type="checkbox"
              checked={providers.includes(provider.id)}
              onChange={(event) =>
                setProviders((current) =>
                  event.target.checked ? [...current, provider.id] : current.filter((id) => id !== provider.id),
                )
              }
              data-testid={`cloud-provider-${provider.id}`}
            />{" "}
            {provider.name}
          </label>
        ))}
      </div>

      <div className={styles.row}>
        <input
          className={styles.field}
          placeholder="AWS regions, e.g. eu-central-1 us-east-1 (default: each profile's region)"
          value={awsRegions}
          onChange={(event) => setAwsRegions(event.target.value)}
          aria-label="AWS regions"
        />
        <input
          className={styles.field}
          placeholder="GCP projects (default: the active gcloud project)"
          value={gcpProjects}
          onChange={(event) => setGcpProjects(event.target.value)}
          aria-label="GCP projects"
        />
        <Button
          primary
          label="Discover clusters"
          waiting={busy === "discover"}
          disabled={Boolean(busy) || !providers.length}
          onClick={() => void discover()}
          data-testid="cloud-discover"
        />
      </div>

      {errors.map((result) => (
        <div key={`${result.provider}-${result.account}`} className={styles.error}>
          {cloudProviders.find((provider) => provider.id === result.provider)?.name} {result.account}: {result.error}
        </div>
      ))}

      {results && !clusters.length && !errors.length && <p className={styles.muted}>No clusters found.</p>}

      {clusters.length > 0 && (
        <>
          <table className={styles.table} data-testid="cloud-clusters">
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    aria-label="Select all"
                    checked={selected.size === clusters.length}
                    onChange={(event) =>
                      setSelected(event.target.checked ? new Set(clusters.map(cloudClusterKey)) : new Set())
                    }
                  />
                </th>
                <th>Cluster</th>
                <th>Provider</th>
                <th>Account</th>
                <th>Location</th>
                <th>Version</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {clusters.map((cluster) => (
                <tr key={cloudClusterKey(cluster)}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Select ${contextNameOf(cluster)}`}
                      checked={selected.has(cloudClusterKey(cluster))}
                      onChange={(event) => toggle(cluster, event.target.checked)}
                    />
                  </td>
                  <td>{cluster.name}</td>
                  <td>{cloudProviders.find((provider) => provider.id === cluster.provider)?.name}</td>
                  <td>{cluster.accountName ?? cluster.account}</td>
                  <td>
                    {cluster.location}
                    {cluster.region ? ` (${cluster.region})` : ""}
                  </td>
                  <td>{cluster.version ?? "-"}</td>
                  <td>{cluster.status ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className={styles.row}>
            <label>
              <input type="checkbox" checked={pin} onChange={(event) => setPin(event.target.checked)} /> Pin to the "
              {cloudHotbarName}" hotbar
            </label>
            <Button
              primary
              label={`Add ${selected.size || ""} selected`.replace("  ", " ")}
              waiting={busy === "import"}
              disabled={Boolean(busy) || !selected.size}
              onClick={() => void importSelected()}
              data-testid="cloud-import"
            />
          </div>
        </>
      )}
    </section>
  );
};

export const CloudClusterImport = withInjectables<Dependencies>(NonInjectedCloudClusterImport, {
  getProps: (di) => ({
    requestFromChannel: di.inject(requestFromChannelInjectionToken),
    findHotbarByName: di.inject(findHotbarByNameInjectable),
    addHotbar: di.inject(addHotbarInjectable),
    showSuccessNotification: di.inject(showSuccessNotificationInjectable),
    showErrorNotification: di.inject(showErrorNotificationInjectable),
  }),
});
