/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { sidebarItemInjectionToken } from "@freelensapp/cluster-sidebar";
import { Icon } from "@freelensapp/icon";
import { getInjectable } from "@ogre-tools/injectable";
import { computed } from "mobx";
import { SidebarMenuItem, sidebarMenuItemIds } from "../../../common/sidebar-menu-items-starting-order";
import routeIsActiveInjectable from "../../../renderer/routes/route-is-active.injectable";
import storesAndApisCanBeCreatedInjectable from "../../../renderer/stores-apis-can-be-created.injectable";
import { getClusterPageMenuOrderInjectable } from "../../user-preferences/common/cluster-page-menu-order.injectable";
import navigateToSecurityInjectable from "../common/navigate-to-security.injectable";
import securityRouteInjectable from "../common/security-route.injectable";
import securitySourceInjectable from "./security-source.injectable";

const id = SidebarMenuItem.Security;

const securitySidebarItemInjectable = getInjectable({
  id,

  instantiate: (di) => {
    // Sidebar items are also read outside cluster frames, by the command
    // palette, where stores cannot be created: the source is injected late.
    const inClusterFrame = di.inject(storesAndApisCanBeCreatedInjectable);
    const getClusterPageMenuOrder = di.inject(getClusterPageMenuOrderInjectable);
    const navigateToSecurity = di.inject(navigateToSecurityInjectable);

    return {
      parentId: null,
      title: "Security",
      getIcon: () => <Icon material="security" />,
      onClick: () => navigateToSecurity(),
      isActive: di.inject(routeIsActiveInjectable, di.inject(securityRouteInjectable)),
      isVisible: computed(() => inClusterFrame && di.inject(securitySourceInjectable).installed.get()),
      orderNumber: getClusterPageMenuOrder(id, sidebarMenuItemIds[id]),
    };
  },

  injectionToken: sidebarItemInjectionToken,
});

export default securitySidebarItemInjectable;
