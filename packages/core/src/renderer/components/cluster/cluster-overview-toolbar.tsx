/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { AskAiButton } from "../../../features/ai-tools/renderer/ask-ai-button";
import { ClusterMetricSwitchers } from "./cluster-metric-switchers";
import { getAvailableClusterMetrics } from "./cluster-metrics";
import clusterOverviewMetricsInjectable from "./cluster-metrics.injectable";
import styles from "./cluster-overview.module.scss";

import type { ClusterMetricData } from "../../../common/k8s-api/endpoints/metrics.api/request-cluster-metrics-by-node-names.injectable";
import type { IAsyncComputed } from "../../../common/utils/async-computed";

export interface ClusterOverviewToolbarProps {
  /** Whether to offer the node role, time range and metric controls. */
  showMetricControls: boolean;
}

interface Dependencies {
  clusterOverviewMetrics: IAsyncComputed<Partial<ClusterMetricData> | undefined>;
}

/**
 * The toolbar of the cluster overview. Its controls drive both the usage chart
 * and the capacity rings, so they sit above the two cards rather than in one.
 */
const NonInjectedClusterOverviewToolbar = observer(
  ({ showMetricControls, clusterOverviewMetrics }: ClusterOverviewToolbarProps & Dependencies) => {
    const { hasCPUMetrics, hasMemoryMetrics } = getAvailableClusterMetrics(clusterOverviewMetrics.value.get());

    return (
      <div
        className={styles.toolbar}
        role="toolbar"
        aria-label="Cluster overview"
        data-testid="cluster-overview-toolbar"
      >
        {showMetricControls && (
          <ClusterMetricSwitchers hasCPUMetrics={hasCPUMetrics} hasMemoryMetrics={hasMemoryMetrics} />
        )}
        <div className={styles.toolbarEnd}>
          <AskAiButton
            label="Ask AI about this cluster"
            data-testid="ask-ai-about-cluster"
            getRequest={() => ({ target: { type: "cluster" }, presetId: "cluster-health" })}
          />
        </div>
      </div>
    );
  },
);

export const ClusterOverviewToolbar = withInjectables<Dependencies, ClusterOverviewToolbarProps>(
  NonInjectedClusterOverviewToolbar,
  {
    getProps: (di, props) => ({
      ...props,
      clusterOverviewMetrics: di.inject(clusterOverviewMetricsInjectable),
    }),
  },
);
