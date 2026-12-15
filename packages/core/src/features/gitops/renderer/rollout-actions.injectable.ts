/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { showErrorNotificationInjectable, showSuccessNotificationInjectable } from "@freelensapp/notifications";
import { getInjectable } from "@ogre-tools/injectable";
import withConfirmationInjectable from "../../../renderer/components/confirm-dialog/with-confirm.injectable";
import apiKubeInjectable from "../../../renderer/k8s/api-kube.injectable";
import { describeRolloutAction, rolloutActionLabels, rolloutPatches } from "./rollouts-model";

import type { ArgoRollout, RolloutActionType } from "./rollouts-model";

export type RunRolloutAction = (rollout: ArgoRollout, action: RolloutActionType) => void;

/**
 * Asks for confirmation of each action, then sends the same merge patches as
 * `kubectl argo rollouts`; the Argo Rollouts controller does the rest.
 */
const runRolloutActionInjectable = getInjectable({
  id: "run-rollout-action",

  instantiate: (di): RunRolloutAction => {
    const withConfirmation = di.inject(withConfirmationInjectable);
    const apiKube = di.inject(apiKubeInjectable);
    const showError = di.inject(showErrorNotificationInjectable);
    const showSuccess = di.inject(showSuccessNotificationInjectable);

    return (rollout, action) => {
      const label = rolloutActionLabels[action];
      const run = async () => {
        if (!rollout.selfLink) {
          showError(`${rollout.name}: its resource has no API link`);

          return;
        }

        try {
          for (const { subresource, patch } of rolloutPatches(rollout, action)) {
            await apiKube.patch(
              subresource ? `${rollout.selfLink}/${subresource}` : rollout.selfLink,
              { data: patch },
              { headers: { "content-type": "application/merge-patch+json" } },
            );
          }

          showSuccess(`${rollout.name}: ${label.toLowerCase()} requested`);
        } catch (error) {
          showError(`${rollout.name}: ${label.toLowerCase()} failed: ${String(error)}`);
        }
      };

      withConfirmation({
        message: describeRolloutAction(rollout, action),
        labelOk: label,
        ok: run,
      })();
    };
  },
});

export default runRolloutActionInjectable;
