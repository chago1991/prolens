/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { computed } from "mobx";
import apiManagerInjectable from "../../../common/k8s-api/api-manager/manager.injectable";
import customResourceDefinitionStoreInjectable from "../../../renderer/components/custom-resource-definitions/store.injectable";
import { securityReportKinds, toSecurityReport, trivyGroup } from "../common/security-model";

import type { KubeObject } from "@freelensapp/kube-object";

import type { IComputedValue } from "mobx";

import type { KubeObjectStore } from "../../../common/k8s-api/kube-object.store";
import type { ReportObject, SecurityReport } from "../common/security-model";

type AnyStore = KubeObjectStore<KubeObject, any, any>;

export interface SecuritySource {
  /** True when Trivy Operator's CRDs are installed. */
  readonly installed: IComputedValue<boolean>;
  readonly stores: IComputedValue<AnyStore[]>;
  readonly reports: IComputedValue<SecurityReport[]>;
  readonly loading: IComputedValue<boolean>;
}

/** Trivy Operator's reports, from the watched stores of their CRDs. */
const securitySourceInjectable = getInjectable({
  id: "security-source",

  instantiate: (di): SecuritySource => {
    const apiManager = di.inject(apiManagerInjectable);
    const crdStore = di.inject(customResourceDefinitionStoreInjectable);

    const definitions = computed(() =>
      crdStore.items.filter((crd) => crd.getGroup() === trivyGroup && crd.getResourceKind() in securityReportKinds),
    );
    const stores = computed(() =>
      definitions
        .get()
        .map(
          (crd) => apiManager.getStore(crd.getResourceApiBase(crd.getPreferredVersion().name)) as AnyStore | undefined,
        )
        .filter((store): store is AnyStore => Boolean(store)),
    );

    return {
      installed: computed(() => definitions.get().length > 0),
      stores,
      reports: computed(() =>
        stores
          .get()
          .flatMap((store) => store.items as unknown as ReportObject[])
          .map(toSecurityReport)
          .filter((report): report is SecurityReport => Boolean(report)),
      ),
      loading: computed(() => stores.get().some((store) => !store.isLoaded && !store.failedLoading)),
    };
  },
});

export default securitySourceInjectable;
