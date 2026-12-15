/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { clusterOverviewUIBlockInjectionToken } from "@freelensapp/metrics";
import { Spinner } from "@freelensapp/spinner";
import { byOrderNumber } from "@freelensapp/utilities";
import { computedInjectManyInjectionToken } from "@ogre-tools/injectable-extension-for-mobx";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import React from "react";
import { ClusterMetricsResourceType } from "../../../common/cluster-types";
import enabledMetricsInjectable from "../../api/catalog/entity/metrics-enabled.injectable";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import eventStoreInjectable from "../events/store.injectable";
import { TabLayout } from "../layout/tab-layout";
import nodeStoreInjectable from "../nodes/store.injectable";
import podStoreInjectable from "../workloads-pods/store.injectable";
import { ClusterIssues } from "./cluster-issues";
import styles from "./cluster-overview.module.scss";
import { ClusterOverviewToolbar } from "./cluster-overview-toolbar";
import { ClusterSummary } from "./cluster-summary";

import type { ClusterOverviewUIBlock } from "@freelensapp/metrics";

import type { IComputedValue } from "mobx";

import type { SubscribeStores } from "../../kube-watch-api/kube-watch-api";
import type { EventStore } from "../events/store";
import type { NodeStore } from "../nodes/store";
import type { PodStore } from "../workloads-pods/store";

interface Dependencies {
  subscribeStores: SubscribeStores;
  podStore: PodStore;
  eventStore: EventStore;
  nodeStore: NodeStore;
  clusterMetricsAreVisible: IComputedValue<boolean>;
  uiBlocks: IComputedValue<ClusterOverviewUIBlock[]>;
}

@observer
class NonInjectedClusterOverview extends React.Component<Dependencies> {
  private readonly disposers: (() => void)[] = [];

  componentDidMount() {
    this.disposers.push(this.props.subscribeStores([this.props.podStore, this.props.eventStore, this.props.nodeStore]));
  }

  componentWillUnmount() {
    this.disposers.forEach((dispose) => dispose());
  }

  renderBlocks() {
    return (
      <div className={styles.ClusterOverview}>
        {[...this.props.uiBlocks.get()].sort(byOrderNumber).map((block) => (
          <block.Component key={block.id} />
        ))}
      </div>
    );
  }

  render() {
    const { eventStore, nodeStore, clusterMetricsAreVisible } = this.props;
    const metricsEnabled = clusterMetricsAreVisible.get();
    const isLoading = !nodeStore.isLoaded || !eventStore.isLoaded;

    return (
      <TabLayout scrollable className={styles.layout} contentClass={styles.content}>
        <ClusterOverviewToolbar showMetricControls={metricsEnabled && !isLoading} />
        <div className={styles.page} data-testid="cluster-overview-page">
          {isLoading ? (
            <Spinner center />
          ) : (
            <>
              <ClusterSummary metricsEnabled={metricsEnabled} />
              {metricsEnabled && this.renderBlocks()}
              <ClusterIssues className={metricsEnabled ? undefined : "OnlyClusterIssues"} />
            </>
          )}
        </div>
      </TabLayout>
    );
  }
}

export const ClusterOverview = withInjectables<Dependencies>(NonInjectedClusterOverview, {
  getProps: (di) => ({
    subscribeStores: di.inject(subscribeStoresInjectable),
    clusterMetricsAreVisible: di.inject(enabledMetricsInjectable, ClusterMetricsResourceType.Cluster),
    podStore: di.inject(podStoreInjectable),
    eventStore: di.inject(eventStoreInjectable),
    nodeStore: di.inject(nodeStoreInjectable),
    uiBlocks: di.inject(computedInjectManyInjectionToken)(clusterOverviewUIBlockInjectionToken),
  }),
});
