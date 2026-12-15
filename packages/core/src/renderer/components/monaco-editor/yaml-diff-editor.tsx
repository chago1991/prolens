/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { withInjectables } from "@ogre-tools/injectable-react";
import { reaction } from "mobx";
import { editor } from "monaco-editor";
import { useEffect, useRef } from "react";
import activeThemeInjectable from "../../themes/active.injectable";

import type { IComputedValue } from "mobx";

import type { LensTheme } from "../../themes/lens-theme";

export interface YamlDiffEditorProps {
  original: string;
  modified: string;
  /** Side by side when wide enough; inline otherwise. */
  sideBySide?: boolean;
  className?: string;
}

interface Dependencies {
  activeTheme: IComputedValue<LensTheme>;
}

/**
 * A read-only Monaco diff of two YAML documents, in the active theme.
 */
const NonInjectedYamlDiffEditor = ({
  original,
  modified,
  sideBySide = true,
  className,
  activeTheme,
}: YamlDiffEditorProps & Dependencies) => {
  const container = useRef<HTMLDivElement>(null);
  const diffEditor = useRef<editor.IStandaloneDiffEditor>(undefined);

  useEffect(() => {
    if (!container.current) {
      return undefined;
    }

    const instance = editor.createDiffEditor(container.current, {
      readOnly: true,
      originalEditable: false,
      automaticLayout: true,
      renderSideBySide: sideBySide,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      theme: activeTheme.get().monacoTheme,
    });
    const originalModel = editor.createModel("", "yaml");
    const modifiedModel = editor.createModel("", "yaml");

    instance.setModel({ original: originalModel, modified: modifiedModel });
    diffEditor.current = instance;

    const stopTheme = reaction(
      () => activeTheme.get().monacoTheme,
      (theme) => editor.setTheme(theme),
    );

    return () => {
      stopTheme();
      instance.dispose();
      originalModel.dispose();
      modifiedModel.dispose();
      diffEditor.current = undefined;
    };
  }, [sideBySide]);

  useEffect(() => {
    const model = diffEditor.current?.getModel();

    if (!model) {
      return;
    }

    if (model.original.getValue() !== original) model.original.setValue(original);
    if (model.modified.getValue() !== modified) model.modified.setValue(modified);
  }, [original, modified, sideBySide]);

  return (
    <div ref={container} className={className} style={{ flex: 1, minHeight: 200 }} data-testid="yaml-diff-editor" />
  );
};

export const YamlDiffEditor = withInjectables<Dependencies, YamlDiffEditorProps>(NonInjectedYamlDiffEditor, {
  getProps: (di, props) => ({
    ...props,
    activeTheme: di.inject(activeThemeInjectable),
  }),
});
