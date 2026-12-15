/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Icon } from "@freelensapp/icon";
import { cssNames } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { getMetricLastPoints } from "../../../common/k8s-api/endpoints/metrics.api";
import eventStoreInjectable from "../events/store.injectable";
import nodeStoreInjectable from "../nodes/store.injectable";
import clusterOverviewMetricsInjectable from "./cluster-metrics.injectable";
import styles from "./cluster-overview.module.scss";

import type { ClusterMetricData } from "../../../common/k8s-api/endpoints/metrics.api/request-cluster-metrics-by-node-names.injectable";
import type { IAsyncComputed } from "../../../common/utils/async-computed";
import type { EventStore } from "../events/store";
import type { NodeStore } from "../nodes/store";

/** The id of the warnings panel, which the warnings chip scrolls to. */
export const clusterWarningsPanelId = "cluster-overview-warnings";

export interface ClusterSummaryProps {
  /** Whether the metrics of the cluster are enabled. */
  metricsEnabled: boolean;
}

interface Dependencies {
  nodeStore: NodeStore;
  eventStore: EventStore;
  clusterOverviewMetrics: IAsyncComputed<Partial<ClusterMetricData> | undefined>;
}

const scrollToWarnings = () => {
  document.getElementById(clusterWarningsPanelId)?.scrollIntoView({ behavior: "smooth", block: "start" });
};

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * The row of facts under the toolbar: the node counts, where the metrics come
 * from and how many warnings the cluster has.
 */
const NonInjectedClusterSummary = observer(
  ({ metricsEnabled, nodeStore, eventStore, clusterOverviewMetrics }: ClusterSummaryProps & Dependencies) => {
    const controlPlaneCount = nodeStore.masterNodes.length;
    const workerCount = nodeStore.workerNodes.length;
    const warningCount =
      nodeStore.items.reduce((count, node) => count + node.getWarningConditions().length, 0) +
      eventStore.getWarnings().length;
    const { cpuCapacity, memoryCapacity } = getMetricLastPoints(clusterOverviewMetrics.value.get() ?? {});
    const metricsAvailable = metricsEnabled && Boolean(cpuCapacity || memoryCapacity);
    const metricsPending = metricsEnabled && clusterOverviewMetrics.pending.get() && !metricsAvailable;

    return (
      <ul className={styles.summary} aria-label="Cluster summary" data-testid="cluster-overview-summary">
        <li className={styles.chip}>{plural(controlPlaneCount, "Control plane node")}</li>
        <li className={styles.chip}>{plural(workerCount, "Worker node")}</li>
        <li className={styles.chip}>
          {metricsAvailable
            ? "Metrics source: Prometheus"
            : metricsPending
              ? "Metrics: loading…"
              : metricsEnabled
                ? "Metrics: not available"
                : "Metrics: hidden"}
        </li>
        <li>
          {warningCount > 0 ? (
            <button
              type="button"
              className={cssNames(styles.chip, styles.chipWarning)}
              onClick={scrollToWarnings}
              data-testid="cluster-overview-warnings-chip"
            >
              <Icon material="warning_amber" size={16} />
              {plural(warningCount, "Warning")}
            </button>
          ) : (
            <span className={cssNames(styles.chip, styles.chipOk)}>
              <Icon material="check_circle" size={16} />
              No issues
            </span>
          )}
        </li>
      </ul>
    );
  },
);

export const ClusterSummary = withInjectables<Dependencies, ClusterSummaryProps>(NonInjectedClusterSummary, {
  getProps: (di, props) => ({
    ...props,
    nodeStore: di.inject(nodeStoreInjectable),
    eventStore: di.inject(eventStoreInjectable),
    clusterOverviewMetrics: di.inject(clusterOverviewMetricsInjectable),
  }),
});
