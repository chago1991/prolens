/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { runInAction } from "mobx";

import type { AddHotbar } from "../../hotbar/storage/common/add.injectable";
import type { FindHotbarByName } from "../../hotbar/storage/common/find-by-name.injectable";
import type { ImportedCloudCluster } from "../common/cloud-clusters";

export const cloudHotbarName = "Cloud";

/**
 * Pins imported clusters to the "Cloud" hotbar, creating it when missing.
 * Returns how many did not fit.
 */
export const pinToCloudHotbar = (
  clusters: ImportedCloudCluster[],
  { findHotbarByName, addHotbar }: { findHotbarByName: FindHotbarByName; addHotbar: AddHotbar },
) => {
  if (!findHotbarByName(cloudHotbarName)) {
    addHotbar({ name: cloudHotbarName });
  }

  const hotbar = findHotbarByName(cloudHotbarName);

  if (!hotbar) {
    return clusters.length;
  }

  let overflow = 0;

  runInAction(() => {
    for (const cluster of clusters) {
      if (hotbar.hasEntity(cluster.clusterId)) {
        continue;
      }

      const index = hotbar.items.indexOf(null);

      if (index < 0) {
        overflow++;
        continue;
      }

      hotbar.items[index] = { entity: { uid: cluster.clusterId, name: cluster.contextName, source: "local" } };
    }
  });

  return overflow;
};
