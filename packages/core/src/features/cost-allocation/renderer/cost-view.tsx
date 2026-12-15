/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Icon } from "@freelensapp/icon";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { useEffect, useState } from "react";
import apiKubeInjectable from "../../../renderer/k8s/api-kube.injectable";
import {
  allocationQuery,
  allocationRequestPath,
  costAggregations,
  costWindows,
  formatMoney,
  parseAllocationResponse,
  summarizeCosts,
} from "../common/cost-model";
import costEndpointInjectable from "./cost-endpoint.injectable";
import styles from "./cost-view.module.scss";

import type { KubeJsonApi } from "@freelensapp/kube-api";

import type { CostAggregation, CostRow, CostWindow } from "../common/cost-model";
import type { CostEndpointState } from "./cost-endpoint.injectable";

interface Dependencies {
  apiKube: KubeJsonApi;
  costEndpoint: CostEndpointState;
}

const percent = (value?: number) => (value === undefined ? "—" : `${Math.round(value * 100)}%`);
const cores = (value?: number) =>
  value === undefined ? "—" : value < 1 ? `${Math.round(value * 1000)}m` : value.toFixed(2);
const gib = (value?: number) => (value === undefined ? "—" : `${(value / 1024 ** 3).toFixed(2)} GiB`);

const NonInjectedCostView = observer(({ apiKube, costEndpoint }: Dependencies) => {
  const endpoint = costEndpoint.endpoint.get();
  const [window, setWindow] = useState<CostWindow>("7d");
  const [aggregate, setAggregate] = useState<CostAggregation>("namespace");
  const [rows, setRows] = useState<CostRow[]>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!endpoint) return undefined;

    let cancelled = false;

    setLoading(true);
    setError(undefined);
    apiKube
      .get(allocationRequestPath(endpoint), { query: allocationQuery(window, aggregate) })
      .then((response) => {
        if (!cancelled) setRows(parseAllocationResponse(response as Record<string, any>));
      })
      .catch((caught) => {
        if (!cancelled) {
          setRows(undefined);
          setError(caught instanceof Error ? caught.message : String(caught));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [apiKube, endpoint, window, aggregate]);

  const days = costWindows.find((candidate) => candidate.id === window)?.days ?? 1;
  const summary = rows ? summarizeCosts(rows, days) : undefined;
  const visible = (rows ?? []).filter((row) => row.name.toLowerCase().includes(search.trim().toLowerCase()));
  const largest = Math.max(1e-9, ...visible.map((row) => row.totalCost));

  return (
    <div className={styles.view} data-testid="cost-view">
      <div className={styles.toolbar}>
        <h2>
          <Icon material="savings" /> Cost
        </h2>
        {endpoint && (
          <span className={styles.muted}>
            {endpoint.provider} · {endpoint.namespace}/{endpoint.service}
          </span>
        )}
        <span className={styles.spacer} />
        <select value={window} onChange={(event) => setWindow(event.target.value as CostWindow)} aria-label="Window">
          {costWindows.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.label}
            </option>
          ))}
        </select>
        <select
          value={aggregate}
          onChange={(event) => setAggregate(event.target.value as CostAggregation)}
          aria-label="Group by"
        >
          {costAggregations.map((candidate) => (
            <option key={candidate} value={candidate}>
              by {candidate.replace("label:", "label ")}
            </option>
          ))}
        </select>
        <input type="search" placeholder="Filter…" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>

      <div className={styles.body}>
        {endpoint === undefined && <p className={styles.muted}>Looking for OpenCost or Kubecost…</p>}
        {endpoint === null && (
          <div className={styles.empty}>
            <h3>No cost model found</h3>
            <p>
              ProLens reads cost allocation from OpenCost or Kubecost running in the cluster, through the API server's
              service proxy. Install OpenCost (for example its Helm chart <code>opencost/opencost</code>), and make sure
              you may list services and use <code>services/proxy</code>.
            </p>
          </div>
        )}
        {error && <p className={styles.error}>Could not read cost allocation: {error}</p>}
        {loading && !rows && <p className={styles.muted}>Loading…</p>}

        {summary && (
          <div className={styles.stats}>
            <div className={styles.stat}>
              <span className={styles.muted}>
                Total, {costWindows.find((candidate) => candidate.id === window)?.label.toLowerCase()}
              </span>
              <strong>{formatMoney(summary.total)}</strong>
            </div>
            <div className={styles.stat}>
              <span className={styles.muted}>Projected per month</span>
              <strong>{formatMoney(summary.monthly)}</strong>
            </div>
            <div className={styles.stat}>
              <span className={styles.muted}>Idle capacity</span>
              <strong>{formatMoney(summary.idle)}</strong>
            </div>
            <div className={styles.stat} title="Cost of CPU and memory that was requested but not used">
              <span className={styles.muted}>Requested but unused</span>
              <strong>{formatMoney(summary.idleRequests)}</strong>
            </div>
          </div>
        )}

        {rows && (
          <table className={styles.table} data-testid="cost-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Total</th>
                <th>CPU</th>
                <th>Memory</th>
                <th>Storage</th>
                <th>Network + LB</th>
                <th>GPU</th>
                <th>CPU req / used</th>
                <th>Memory req / used</th>
                <th>Efficiency</th>
                <th>Unused requests</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.name} className={row.special ? styles.special : undefined}>
                  <td>{row.name}</td>
                  <td>
                    <span className={styles.bar} style={{ width: `${(row.totalCost / largest) * 100}%` }} />
                    {formatMoney(row.totalCost)}
                  </td>
                  <td>{formatMoney(row.cpuCost)}</td>
                  <td>{formatMoney(row.ramCost)}</td>
                  <td>{formatMoney(row.pvCost)}</td>
                  <td>{formatMoney(row.networkCost + row.loadBalancerCost)}</td>
                  <td>{formatMoney(row.gpuCost)}</td>
                  <td>
                    {cores(row.cpuRequest)} / {cores(row.cpuUsage)}
                  </td>
                  <td>
                    {gib(row.ramRequest)} / {gib(row.ramUsage)}
                  </td>
                  <td>{percent(row.efficiency)}</td>
                  <td>{row.idleRequestCost ? formatMoney(row.idleRequestCost) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
});

export const CostView = withInjectables<Dependencies>(NonInjectedCostView, {
  getProps: (di, props) => ({
    ...props,
    apiKube: di.inject(apiKubeInjectable),
    costEndpoint: di.inject(costEndpointInjectable),
  }),
});
