/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Spinner } from "@freelensapp/spinner";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { useState } from "react";
import { AskAiButton } from "../../../../features/ai-tools/renderer/ask-ai-button";
import { Badge } from "../../badge";
import { Checkbox } from "../../checkbox";
import { Notice } from "../../extensions/notice";
import { YamlDiffEditor } from "../../monaco-editor/yaml-diff-editor";
import { EditorPanel } from "../editor-panel";
import { InfoPanel } from "../info-panel";
import editResourceModelInjectable from "./edit-resource-model/edit-resource-model.injectable";

import type { EditResourceModel } from "./edit-resource-model/edit-resource-model.injectable";

export interface EditResourceProps {
  tabId: string;
}

interface Dependencies {
  model: EditResourceModel;
}

type CompareMode = "off" | "changes" | "last-applied";

const NonInjectedEditResource = observer(({ model, tabId }: EditResourceProps & Dependencies) => {
  const [compare, setCompare] = useState<CompareMode>("off");
  const lastApplied = model.shouldShowErrorAboutNoResource ? undefined : model.lastAppliedYaml;
  const original = compare === "last-applied" ? (lastApplied ?? "") : compare === "changes" ? model.originalYaml : "";

  return (
    <div className="EditResource flex flex-col">
      {model.shouldShowErrorAboutNoResource ? (
        <Notice>Resource not found</Notice>
      ) : (
        <>
          <InfoPanel
            tabId={tabId}
            error={model.configuration.error.value.get()}
            submit={model.save}
            showNotifications={false}
            submitLabel="Save"
            submittingMessage="Applying..."
            submitTestId={`save-edit-resource-from-tab-for-${tabId}`}
            submitAndCloseTestId={`save-and-close-edit-resource-from-tab-for-${tabId}`}
            cancelTestId={`cancel-edit-resource-from-tab-for-${tabId}`}
            submittingTestId={`saving-edit-resource-from-tab-for-${tabId}`}
            controls={
              <div className="resource-info flex gap-2 items-center">
                <span>Kind:</span>
                <Badge label={model.kind} />
                <span>Name:</span>
                <Badge label={model.name} />
                <span>Namespace:</span>
                <Badge label={model.namespace} />
                <Checkbox label="Sort" value={model.sortKeys.value.get()} onChange={model.sortKeys.onChange} />
                <Checkbox
                  label="Managed Fields"
                  value={model.managedFields.value.get()}
                  onChange={model.managedFields.onChange}
                />
                <label className="flex gap-1 items-center">
                  <span>Compare:</span>
                  <select
                    value={compare}
                    onChange={(event) => setCompare(event.target.value as CompareMode)}
                    aria-label="Compare YAML"
                    data-testid={`compare-yaml-${tabId}`}
                  >
                    <option value="off">Off (edit)</option>
                    <option value="changes">Unsaved changes</option>
                    <option value="last-applied" disabled={!lastApplied}>
                      Last applied configuration{lastApplied ? "" : " (none)"}
                    </option>
                  </select>
                </label>
                <AskAiButton
                  label="Ask AI about this YAML"
                  data-testid={`ask-ai-about-yaml-${tabId}`}
                  getRequest={() => ({
                    target: {
                      type: "yaml",
                      resource: {
                        kind: model.kind,
                        apiVersion: model.resource?.apiVersion ?? "v1",
                        name: model.name,
                        namespace: model.namespace,
                      },
                      yaml: model.configuration.value.get(),
                    },
                    presetId: "explain-config",
                  })}
                />
              </div>
            }
          />
          {compare === "off" ? (
            <EditorPanel
              tabId={tabId}
              value={model.configuration.value.get()}
              onChange={model.configuration.onChange}
              onError={model.configuration.error.onChange}
            />
          ) : (
            <YamlDiffEditor original={original} modified={model.configuration.value.get()} />
          )}
        </>
      )}
    </div>
  );
});

export const EditResource = withInjectables<Dependencies, EditResourceProps>(NonInjectedEditResource, {
  getPlaceholder: () => <Spinner center data-testid="edit-resource-tab-spinner" />,
  getProps: async (di, props) => ({
    ...props,
    model: await di.inject(editResourceModelInjectable, props.tabId),
  }),
});
