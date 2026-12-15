/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { routeSpecificComponentInjectionToken } from "../../../renderer/routes/route-specific-component-injection-token";
import securityRouteInjectable from "../common/security-route.injectable";
import { SecurityView } from "./components/security-view";

const securityRouteComponentInjectable = getInjectable({
  id: "security-route-component",

  instantiate: (di) => ({
    route: di.inject(securityRouteInjectable),
    Component: SecurityView,
  }),

  injectionToken: routeSpecificComponentInjectionToken,
});

export default securityRouteComponentInjectable;
