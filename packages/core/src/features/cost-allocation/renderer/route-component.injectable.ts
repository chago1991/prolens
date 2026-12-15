/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { routeSpecificComponentInjectionToken } from "../../../renderer/routes/route-specific-component-injection-token";
import costRouteInjectable from "../common/cost-route.injectable";
import { CostView } from "./cost-view";

const costRouteComponentInjectable = getInjectable({
  id: "cost-route-component",

  instantiate: (di) => ({
    route: di.inject(costRouteInjectable),
    Component: CostView,
  }),

  injectionToken: routeSpecificComponentInjectionToken,
});

export default costRouteComponentInjectable;
