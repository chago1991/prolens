/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { sidebarItemInjectionToken } from "@freelensapp/cluster-sidebar";
import { Icon } from "@freelensapp/icon";
import { getInjectable } from "@ogre-tools/injectable";
import { computed } from "mobx";
import { navigateToRouteInjectionToken } from "../../../common/front-end-routing/navigate-to-route-injection-token";
import { SidebarMenuItem, sidebarMenuItemIds } from "../../../common/sidebar-menu-items-starting-order";
import routeIsActiveInjectable from "../../../renderer/routes/route-is-active.injectable";
import storesAndApisCanBeCreatedInjectable from "../../../renderer/stores-apis-can-be-created.injectable";
import { getClusterPageMenuOrderInjectable } from "../../user-preferences/common/cluster-page-menu-order.injectable";
import costRouteInjectable from "../common/cost-route.injectable";
import costEndpointInjectable from "./cost-endpoint.injectable";

const id = SidebarMenuItem.Cost;

const costSidebarItemInjectable = getInjectable({
  id,

  instantiate: (di) => {
    const route = di.inject(costRouteInjectable);
    const navigateToRoute = di.inject(navigateToRouteInjectionToken);
    const inClusterFrame = di.inject(storesAndApisCanBeCreatedInjectable);
    const getClusterPageMenuOrder = di.inject(getClusterPageMenuOrderInjectable);

    return {
      parentId: null,
      title: "Cost",
      getIcon: () => <Icon material="savings" />,
      onClick: () => navigateToRoute(route),
      isActive: di.inject(routeIsActiveInjectable, route),
      // The endpoint is injected late: sidebar items are also read outside
      // cluster frames, where the Kubernetes API is not available.
      isVisible: computed(() => inClusterFrame && Boolean(di.inject(costEndpointInjectable).endpoint.get())),
      orderNumber: getClusterPageMenuOrder(id, sidebarMenuItemIds[id]),
    };
  },

  injectionToken: sidebarItemInjectionToken,
});

export default costSidebarItemInjectable;
