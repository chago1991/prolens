/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Icon } from "@freelensapp/icon";
import { cssNames } from "@freelensapp/utilities";
import { availableRolloutActions, rolloutActionLabels } from "../rollouts-model";
import styles from "./gitops-view.module.scss";

import type { ArgoRollout, RolloutActionType } from "../rollouts-model";

const phaseTone = (rollout: ArgoRollout) =>
  cssNames(styles.pill, {
    [styles.good]: rollout.phase === "Healthy" && !rollout.paused,
    [styles.drift]: rollout.paused || rollout.phase === "Paused",
    [styles.bad]: rollout.aborted || rollout.phase === "Degraded",
    [styles.busy]: rollout.phase === "Progressing",
  });

const Steps = ({ rollout }: { rollout: ArgoRollout }) =>
  rollout.steps.length === 0 ? (
    <span className={styles.muted}>none</span>
  ) : (
    <span className={styles.links}>
      {rollout.steps.map((step) => (
        <span
          key={step.index}
          className={cssNames(styles.pill, {
            [styles.good]: rollout.currentStep !== undefined && step.index < rollout.currentStep,
            [styles.busy]: step.index === rollout.currentStep,
          })}
        >
          {step.index + 1}. {step.label}
        </span>
      ))}
    </span>
  );

export const GitOpsRollouts = ({
  items,
  showDetails,
  onAction,
}: {
  items: readonly ArgoRollout[];
  showDetails: (selfLink: string) => void;
  onAction: (rollout: ArgoRollout, action: RolloutActionType) => void;
}) =>
  items.length === 0 ? (
    <p className={styles.muted}>No rollout matches.</p>
  ) : (
    <div className={styles.grid}>
      {items.map((rollout) => (
        <div
          key={rollout.id}
          className={cssNames(styles.card, styles.staticCard, {
            [styles.attention]: rollout.aborted || rollout.phase === "Degraded",
          })}
          data-testid={`gitops-rollout-${rollout.name}`}
        >
          <span className={styles.cardHead}>
            <strong>{rollout.name}</strong>
            <span className={styles.muted}>{rollout.namespace}</span>
          </span>
          <span className={styles.pills}>
            <span className={phaseTone(rollout)}>{rollout.aborted ? "Aborted" : rollout.phase}</span>
            <span className={styles.pill}>{rollout.strategy}</span>
            {rollout.paused && <span className={cssNames(styles.pill, styles.drift)}>Paused</span>}
            {rollout.setWeight !== undefined && <span className={styles.pill}>canary {rollout.setWeight}%</span>}
          </span>
          <dl className={styles.facts}>
            <div className={styles.factRow}>
              <dt>Replicas</dt>
              <dd>
                {rollout.replicas.ready}/{rollout.replicas.desired} ready, {rollout.replicas.updated} updated,{" "}
                {rollout.replicas.available} available
              </dd>
            </div>
            {rollout.strategy === "Canary" && (
              <div className={styles.factRow}>
                <dt>Step</dt>
                <dd>
                  {rollout.currentStep !== undefined
                    ? `${Math.min(rollout.currentStep + 1, rollout.steps.length)} of ${rollout.steps.length}`
                    : "—"}
                </dd>
              </div>
            )}
            {rollout.strategy === "Canary" && (
              <div className={styles.factRow}>
                <dt>Steps</dt>
                <dd>
                  <Steps rollout={rollout} />
                </dd>
              </div>
            )}
            {rollout.strategy === "BlueGreen" && (
              <div className={styles.factRow}>
                <dt>Services</dt>
                <dd>
                  active {rollout.activeService ?? "—"}, preview {rollout.previewService ?? "—"}
                </dd>
              </div>
            )}
            <div className={styles.factRow}>
              <dt>Revisions</dt>
              <dd>
                stable {rollout.stableHash ?? "—"}, current {rollout.currentHash ?? "—"}
              </dd>
            </div>
            <div className={styles.factRow}>
              <dt>Images</dt>
              <dd>{rollout.images.join(", ") || "—"}</dd>
            </div>
            {rollout.pauseReasons.length > 0 && (
              <div className={styles.factRow}>
                <dt>Paused by</dt>
                <dd>{rollout.pauseReasons.join(", ")}</dd>
              </div>
            )}
          </dl>
          {rollout.message && <span className={styles.errorLine}>{rollout.message}</span>}
          <div className={styles.actions}>
            {availableRolloutActions(rollout).map((action) => (
              <button
                key={action}
                type="button"
                onClick={() => onAction(rollout, action)}
                data-testid={`rollout-${action}-${rollout.name}`}
              >
                {rolloutActionLabels[action]}
              </button>
            ))}
            {rollout.selfLink && (
              <button type="button" onClick={() => showDetails(rollout.selfLink as string)}>
                <Icon material="open_in_new" smallest /> YAML and events
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
