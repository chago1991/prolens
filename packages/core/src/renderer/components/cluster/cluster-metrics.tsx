/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Spinner } from "@freelensapp/spinner";
import { bytesToUnits, cssNames } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { useRef } from "react";
import { getMetricLastPoints, normalizeMetrics } from "../../../common/k8s-api/endpoints/metrics.api";
import activeThemeInjectable from "../../themes/active.injectable";
import { BarChart } from "../chart";
import clusterOverviewMetricsInjectable from "./cluster-metrics.injectable";
import styles from "./cluster-metrics.module.scss";
import { ClusterNoMetrics } from "./cluster-no-metrics";
import selectedMetricsTimeRangeInjectable from "./overview/selected-metrics-time-range.injectable";
import selectedMetricsTypeInjectable from "./overview/selected-metrics-type.injectable";
import selectedNodeRoleForMetricsInjectable from "./overview/selected-node-role-for-metrics.injectable";
import { createMetricsTimeRangeKey } from "./overview/time-range-key";

import type { ChartOptions, ChartType, TooltipItem } from "chart.js";
import type { IComputedValue } from "mobx";

import type { ClusterMetricData } from "../../../common/k8s-api/endpoints/metrics.api/request-cluster-metrics-by-node-names.injectable";
import type { IAsyncComputed } from "../../../common/utils/async-computed";
import type { LensTheme } from "../../themes/lens-theme";
import type { SelectedMetricsTimeRange } from "./overview/selected-metrics-time-range.injectable";
import type { SelectedMetricsType } from "./overview/selected-metrics-type.injectable";
import type { SelectedNodeRoleForMetrics } from "./overview/selected-node-role-for-metrics.injectable";

interface Dependencies {
  clusterOverviewMetrics: IAsyncComputed<Partial<ClusterMetricData> | undefined>;
  selectedMetricsType: SelectedMetricsType;
  selectedNodeRoleForMetrics: SelectedNodeRoleForMetrics;
  selectedMetricsTimeRange: SelectedMetricsTimeRange;
  activeTheme: IComputedValue<LensTheme>;
}

/**
 * Whether the cluster metrics hold a CPU and a memory series, which decides
 * which metric the overview toolbar offers.
 */
export const getAvailableClusterMetrics = (metrics: Partial<ClusterMetricData> | undefined) => ({
  hasCPUMetrics: normalizeMetrics(metrics?.cpuUsage).data.result[0].values.length > 0,
  hasMemoryMetrics: normalizeMetrics(metrics?.memoryUsage).data.result[0].values.length > 0,
});

const NonInjectedClusterMetrics = observer((props: Dependencies) => {
  const {
    clusterOverviewMetrics,
    selectedMetricsType,
    selectedNodeRoleForMetrics,
    selectedMetricsTimeRange,
    activeTheme,
  } = props;
  const currentRangeKey = createMetricsTimeRangeKey(selectedMetricsTimeRange.value.get());
  const lastResolvedRangeKeyRef = useRef<string | undefined>(undefined);
  const isPending = clusterOverviewMetrics.pending.get();

  if (!isPending) {
    lastResolvedRangeKeyRef.current = currentRangeKey;
  }

  const visibleMetrics =
    isPending && currentRangeKey !== lastResolvedRangeKeyRef.current ? undefined : clusterOverviewMetrics.value.get();
  const { start: minTime, end: maxTime } = selectedMetricsTimeRange.timestamps.get();
  const { memoryCapacity, cpuCapacity } = getMetricLastPoints(visibleMetrics ?? {});
  const metricType = selectedMetricsType.value.get();
  const metricNodeRole = selectedNodeRoleForMetrics.value.get();
  const metricValues =
    metricType === "cpu"
      ? normalizeMetrics(visibleMetrics?.cpuUsage).data.result[0].values
      : normalizeMetrics(visibleMetrics?.memoryUsage).data.result[0].values;
  const usageColor = activeTheme.get().colors.chartUsageColor;
  const data = metricValues.map((value) => ({
    x: value[0] * 1000, // Convert Unix seconds to milliseconds for Chart.js
    y: parseFloat(value[1]).toFixed(3),
  }));

  const datasets = [
    {
      id: metricType + metricNodeRole,
      label: `${metricType.toUpperCase()} usage`,
      borderColor: usageColor,
      data,
    },
  ];
  const cpuOptions: ChartOptions = {
    scales: {
      y: {
        beginAtZero: true,
        ticks: {
          callback: (value) => value,
        },
      },
    },
    plugins: {
      tooltip: {
        callbacks: {
          label: (context: TooltipItem<ChartType>) => {
            if (!context.dataIndex) {
              return "<unknown>";
            }

            const value = context.parsed.y;

            return value?.toString() ?? "<unknown>";
          },
        },
      },
    },
  };
  const memoryOptions: ChartOptions = {
    scales: {
      y: {
        beginAtZero: true,
        ticks: {
          callback: (value) => (!value ? 0 : bytesToUnits(parseInt(`${value}`))),
        },
      },
    },
    plugins: {
      tooltip: {
        callbacks: {
          label: (context: TooltipItem<ChartType>) => {
            if (!context.dataIndex) {
              return "<unknown>";
            }

            const value = context.parsed.y;

            return bytesToUnits(parseInt(`${value}`), { precision: 3 });
          },
        },
      },
    },
  };
  const options = metricType === "cpu" ? cpuOptions : memoryOptions;

  const renderMetrics = () => {
    if (!metricValues.length && isPending) {
      return <Spinner center />;
    }

    const selectedCapacity = metricType === "cpu" ? cpuCapacity : memoryCapacity;

    if (!selectedCapacity) {
      return <ClusterNoMetrics className={styles.empty} />;
    }

    return (
      <BarChart
        name={`${metricNodeRole}-${metricType}`}
        options={options}
        data={{ datasets }}
        showLegend={false}
        variant="area"
        className={styles.chart}
        minTime={minTime}
        maxTime={maxTime}
      />
    );
  };

  return (
    <section className={cssNames(styles.ClusterMetrics, "flex flex-col")} aria-labelledby="cluster-usage-title">
      <h2 className={styles.title} id="cluster-usage-title">
        Usage over time
      </h2>
      {renderMetrics()}
    </section>
  );
});

export const ClusterMetrics = withInjectables<Dependencies>(NonInjectedClusterMetrics, {
  getProps: (di) => ({
    clusterOverviewMetrics: di.inject(clusterOverviewMetricsInjectable),
    selectedMetricsType: di.inject(selectedMetricsTypeInjectable),
    selectedNodeRoleForMetrics: di.inject(selectedNodeRoleForMetricsInjectable),
    selectedMetricsTimeRange: di.inject(selectedMetricsTimeRangeInjectable),
    activeTheme: di.inject(activeThemeInjectable),
  }),
});
