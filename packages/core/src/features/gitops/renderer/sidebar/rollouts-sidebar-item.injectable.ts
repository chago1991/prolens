/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { sidebarItemInjectionToken } from "@freelensapp/cluster-sidebar";
import { getInjectable } from "@ogre-tools/injectable";
import gitOpsSidebarItemInjectable from "../sidebar-item.injectable";
import { gitOpsSectionSidebarItem } from "./gitops-section-sidebar-item";

const gitOpsRolloutsSidebarItemInjectable = getInjectable({
  id: "sidebar-item-gitops-rollouts",

  instantiate: (di) =>
    gitOpsSectionSidebarItem(di, {
      parentId: gitOpsSidebarItemInjectable.id,
      title: "Rollouts",
      section: "rollouts",
      orderNumber: 35,
      tool: "Argo Rollouts",
    }),

  injectionToken: sidebarItemInjectionToken,
});

export default gitOpsRolloutsSidebarItemInjectable;
