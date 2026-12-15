/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { Radio, RadioGroup } from "../radio";
import styles from "./cluster-metric-switchers.module.css";
import { MetricsTimeRangeSelector } from "./metrics-time-range-selector";
import selectedMetricsTypeInjectable from "./overview/selected-metrics-type.injectable";
import selectedNodeRoleForMetricsInjectable from "./overview/selected-node-role-for-metrics.injectable";

import type { SelectedMetricsType } from "./overview/selected-metrics-type.injectable";
import type { SelectedNodeRoleForMetrics } from "./overview/selected-node-role-for-metrics.injectable";

interface Dependencies {
  selectedMetricsType: SelectedMetricsType;
  selectedNodeRoleForMetrics: SelectedNodeRoleForMetrics;
}

interface ClusterMetricSwitchersProps {
  hasCPUMetrics: boolean;
  hasMemoryMetrics: boolean;
}

const NonInjectedClusterMetricSwitchers = observer(
  ({
    selectedMetricsType,
    selectedNodeRoleForMetrics,
    hasCPUMetrics,
    hasMemoryMetrics,
  }: Dependencies & ClusterMetricSwitchersProps) => (
    <div className={`flex ${styles.container}`}>
      <div className={styles.nodeRoleBox}>
        <RadioGroup
          asButtons
          className={`RadioGroup flex ${styles.segmented}`}
          value={selectedNodeRoleForMetrics.value.get()}
          onChange={selectedNodeRoleForMetrics.set}
        >
          <Radio label="Control plane" value="master" disabled={!selectedNodeRoleForMetrics.hasMasterNodes.get()} />
          <Radio label="Worker" value="worker" disabled={!selectedNodeRoleForMetrics.hasWorkerNodes.get()} />
        </RadioGroup>
      </div>
      <div className={styles.timeRangeBox}>
        <MetricsTimeRangeSelector />
      </div>
      <div className={styles.metricTypeBox}>
        <RadioGroup
          asButtons
          className={`RadioGroup flex ${styles.segmented}`}
          value={selectedMetricsType.value.get()}
          onChange={selectedMetricsType.set}
        >
          <Radio label="CPU" value="cpu" disabled={!hasCPUMetrics} />
          <Radio label="Memory" value="memory" disabled={!hasMemoryMetrics} />
        </RadioGroup>
      </div>
    </div>
  ),
);

export const ClusterMetricSwitchers = withInjectables<Dependencies, ClusterMetricSwitchersProps>(
  NonInjectedClusterMetricSwitchers,
  {
    getProps: (di, props) => ({
      ...props,
      selectedMetricsType: di.inject(selectedMetricsTypeInjectable),
      selectedNodeRoleForMetrics: di.inject(selectedNodeRoleForMetricsInjectable),
    }),
  },
);
