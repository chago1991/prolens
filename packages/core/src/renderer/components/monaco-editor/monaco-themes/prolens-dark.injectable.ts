/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */
import { getInjectable } from "@ogre-tools/injectable";
import { customMonacoThemeInjectionToken } from "../monaco-themes";

// Editor colours of the ProLens Dark palette: the editor sits on the window
// canvas, the current line and gutter on the raised surface, and YAML keys,
// strings and numbers take the palette's accent, success and warning hues.
const proLensDarkMonacoThemeInjectable = getInjectable({
  id: "prolens-dark-monaco-theme",
  instantiate: () => ({
    name: "prolens-dark",
    base: "vs-dark" as const,
    inherit: true,
    rules: [
      { token: "", foreground: "d4d5d7", background: "191a1c" },
      { token: "comment", foreground: "7a7d82", fontStyle: "italic" },
      { token: "type", foreground: "6cb4ee" },
      { token: "key", foreground: "6cb4ee" },
      { token: "string", foreground: "a5d6a7" },
      { token: "string.yaml", foreground: "a5d6a7" },
      { token: "number", foreground: "ffb74d" },
      { token: "keyword", foreground: "d68fd9" },
      { token: "operators", foreground: "abacae" },
      { token: "delimiter", foreground: "8a8c90" },
      { token: "tag", foreground: "d68fd9" },
    ],
    colors: {
      "editor.background": "#191a1c",
      "editor.foreground": "#d4d5d7",
      "editorGutter.background": "#191a1c",
      "editorLineNumber.foreground": "#5c5f64",
      "editorLineNumber.activeForeground": "#abacae",
      "editor.lineHighlightBackground": "#1f2123",
      "editor.lineHighlightBorder": "#1f2123",
      "editor.selectionBackground": "#3d90ce40",
      "editor.inactiveSelectionBackground": "#3d90ce26",
      "editorCursor.foreground": "#3d90ce",
      "editorIndentGuide.background1": "#2d2e31",
      "editorIndentGuide.activeBackground1": "#414348",
      "editorWhitespace.foreground": "#2d2e31",
      "editorWidget.background": "#1f2123",
      "editorWidget.border": "#2d2e31",
      "editorSuggestWidget.background": "#1f2123",
      "editorSuggestWidget.border": "#2d2e31",
      "editorSuggestWidget.selectedBackground": "#282a2d",
      "editorHoverWidget.background": "#1f2123",
      "editorHoverWidget.border": "#2d2e31",
      "scrollbarSlider.background": "#41434880",
      "scrollbarSlider.hoverBackground": "#414348",
      "scrollbarSlider.activeBackground": "#5c5f64",
      "minimap.background": "#191a1c",
    },
  }),
  injectionToken: customMonacoThemeInjectionToken,
});

export default proLensDarkMonacoThemeInjectable;
