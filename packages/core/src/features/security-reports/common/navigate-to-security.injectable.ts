/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { navigateToRouteInjectionToken } from "../../../common/front-end-routing/navigate-to-route-injection-token";
import securityRouteInjectable from "./security-route.injectable";

import type { SecuritySection } from "./security-route.injectable";

export type NavigateToSecurity = (section?: SecuritySection) => void;

const navigateToSecurityInjectable = getInjectable({
  id: "navigate-to-security",

  instantiate: (di): NavigateToSecurity => {
    const navigateToRoute = di.inject(navigateToRouteInjectionToken);
    const route = di.inject(securityRouteInjectable);

    return (section) => navigateToRoute(route, { parameters: { section } });
  },
});

export default navigateToSecurityInjectable;
