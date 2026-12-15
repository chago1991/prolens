/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { bytesToUnits } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { useEffect, useState } from "react";
import apiKubeInjectable from "../../../k8s/api-kube.injectable";
import styles from "./metrics-server-usage.module.scss";
import { shareOf, summarizeNodeUsage } from "./node-usage";

import type { KubeJsonApi } from "@freelensapp/kube-api";

import type { ClusterUsage } from "./node-usage";

interface Dependencies {
  apiKube: KubeJsonApi;
}

const refreshMs = 30_000;

const Meter = ({
  label,
  used,
  total,
  format,
}: {
  label: string;
  used: number;
  total: number;
  format: (value: number) => string;
}) => {
  const share = shareOf(used, total);

  return (
    <div className={styles.meter}>
      <span>
        {label}: <strong>{Math.round(share * 100)}%</strong>{" "}
        <span className={styles.muted}>
          {format(used)} of {format(total)}
        </span>
      </span>
      <span className={styles.track}>
        <span
          className={share > 0.9 ? styles.high : share > 0.75 ? styles.warn : styles.fill}
          style={{ width: `${Math.min(100, share * 100)}%` }}
        />
      </span>
    </div>
  );
};

const cores = (value: number) => (value < 10 ? value.toFixed(2) : value.toFixed(0));

/**
 * The cluster's current CPU and memory usage from metrics-server, shown where
 * the Prometheus charts would be when no Prometheus is configured.
 */
const NonInjectedMetricsServerUsage = ({ apiKube }: Dependencies) => {
  const [usage, setUsage] = useState<ClusterUsage | null>();

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const [nodes, metrics] = await Promise.all([
          apiKube.get("/api/v1/nodes") as Promise<{ items?: Record<string, any>[] }>,
          apiKube.get("/apis/metrics.k8s.io/v1beta1/nodes") as Promise<{ items?: Record<string, any>[] }>,
        ]);

        if (!cancelled) setUsage(summarizeNodeUsage(nodes?.items ?? [], metrics?.items ?? []));
      } catch {
        if (!cancelled) setUsage(null);
      }
    };

    void load();

    const timer = setInterval(() => void load(), refreshMs);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [apiKube]);

  if (!usage?.nodes.length) {
    return null;
  }

  return (
    <div className={styles.usage} data-testid="metrics-server-usage">
      <h4>Live usage from metrics-server</h4>
      <Meter
        label="CPU"
        used={usage.cpuUsed}
        total={usage.cpuAllocatable}
        format={(value) => `${cores(value)} cores`}
      />
      <Meter
        label="Memory"
        used={usage.memoryUsed}
        total={usage.memoryAllocatable}
        format={(value) => bytesToUnits(value)}
      />
      <table className={styles.nodes}>
        <thead>
          <tr>
            <th>Node</th>
            <th>CPU</th>
            <th>Memory</th>
          </tr>
        </thead>
        <tbody>
          {usage.nodes.slice(0, 8).map((node) => (
            <tr key={node.name}>
              <td>{node.name}</td>
              <td>{Math.round(shareOf(node.cpuUsed, node.cpuAllocatable) * 100)}%</td>
              <td>{Math.round(shareOf(node.memoryUsed, node.memoryAllocatable) * 100)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      {usage.missing.length > 0 && (
        <p className={styles.muted}>No metrics yet for: {usage.missing.slice(0, 5).join(", ")}</p>
      )}
    </div>
  );
};

export const MetricsServerUsage = withInjectables<Dependencies>(NonInjectedMetricsServerUsage, {
  getProps: (di, props) => ({ ...props, apiKube: di.inject(apiKubeInjectable) }),
});
