/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { observable, runInAction } from "mobx";
import apiKubeInjectable from "../../../renderer/k8s/api-kube.injectable";
import { costServiceCandidates, endpointFromService } from "../common/cost-model";

import type { IObservableValue } from "mobx";

import type { CostEndpoint } from "../common/cost-model";

export interface CostEndpointState {
  /** undefined while looking, null when no cost model was found. */
  readonly endpoint: IObservableValue<CostEndpoint | null | undefined>;
}

/**
 * Looks once per cluster frame for an OpenCost or Kubecost service, by the
 * labels their charts set. Read-only: lists services.
 */
const costEndpointInjectable = getInjectable({
  id: "cost-endpoint",

  instantiate: (di): CostEndpointState => {
    const endpoint = observable.box<CostEndpoint | null | undefined>(undefined, { deep: false });
    const apiKube = di.inject(apiKubeInjectable);

    void (async () => {
      for (const candidate of costServiceCandidates) {
        try {
          const list = (await apiKube.get("/api/v1/services", {
            query: { labelSelector: candidate.labelSelector },
          })) as { items?: Record<string, any>[] };
          const found = list.items?.map((service) => endpointFromService(candidate, service)).find(Boolean);

          if (found) {
            runInAction(() => endpoint.set(found));

            return;
          }
        } catch {
          // Not allowed to list services cluster-wide, or no such service: try the next selector.
        }
      }

      runInAction(() => endpoint.set(null));
    })();

    return { endpoint };
  },
});

export default costEndpointInjectable;
