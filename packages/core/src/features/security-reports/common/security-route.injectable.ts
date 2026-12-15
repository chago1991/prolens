/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { computed } from "mobx";
import { frontEndRouteInjectionToken } from "../../../common/front-end-routing/front-end-route-injection-token";

import type { Route } from "../../../common/front-end-routing/front-end-route-injection-token";

export const securitySections = ["vulnerabilities", "misconfigurations", "secrets", "rbac", "compliance"] as const;

export type SecuritySection = (typeof securitySections)[number];

export interface SecurityPathParameters {
  section?: SecuritySection;
}

const securityRouteInjectable = getInjectable({
  id: "security-route",

  instantiate: (): Route<SecurityPathParameters> => ({
    path: "/security/:section?",
    clusterFrame: true,
    isEnabled: computed(() => true),
  }),

  injectionToken: frontEndRouteInjectionToken,
});

export default securityRouteInjectable;
