# UI Audit

The visual problems this redesign addresses, the rule that resolves each one,
and where that rule lives. The reference is Lens Desktop; the tokens are in
[`DESIGN-SYSTEM.md`](./DESIGN-SYSTEM.md).

## Typography

| Problem                                                                              | Rule                                                         | Where                     |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------ | ------------------------- |
| Roboto renders wider and looser than the Lens UI font at the same size               | Inter is the UI font; system and Noto fonts are fallbacks    | `fonts.scss`, `app.scss`  |
| Sizes were scattered literals                                                        | Every size derives from `--font-size` through named steps    | `app.scss` `:root`        |
| A global `tnum` feature spaced out hyphens in names                                  | No global font features; numeric columns opt in              | `app.scss`                |
| Letter-spacing on hotbar avatars broke Material Icons ligatures, leaving blank tiles | No letter-spacing on anything that renders an icon ligature  | `hotbar-icon.module.scss` |
| Headings in the accent blue competed with data                                       | Headings use strong text, semibold, slight negative tracking | `app.scss`                |

## Colour and surfaces

| Problem                                                                      | Rule                                                                                  | Where                                                                                     |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Selected navigator, tree, catalog and radio items used a saturated blue fill | Selection is `surfaceActive` with strong text; the accent appears only as a thin line | `sidebar-items.module.scss`, `tree-view.module.scss`, `catalog.module.scss`, `radio.scss` |
| The navigator had a gradient shadow                                          | Plain `canvas` surface                                                                | `sidebar.module.scss`                                                                     |
| The drawer header was a blue band                                            | Neutral header with a 2px accent line                                                 | `drawer.scss`                                                                             |
| Chart colours were hard-coded per component                                  | Chart series come from theme tokens                                                   | `lens-theme.ts`, `create-theme.ts`, `palettes.ts`                                         |
| Input borders matched card borders and disappeared                           | Inputs use `borderStrong`                                                             | `create-theme.ts`                                                                         |

## Navigator and hotbar

| Problem                                                                                   | Rule                                                                    | Where                                      |
| ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------ |
| Expand arrows sat at the right edge, away from the label                                  | Chevron on the left, then icon, then label                              | `sidebar-item.tsx`                         |
| Nesting had no visual guide                                                               | A 1px indent guide per level; the active branch in the cluster's colour | `sidebar-items.module.scss`, `sidebar.tsx` |
| Rows were taller than Lens                                                                | `--nav-row-height` 29px                                                 | `sidebar-items.module.scss`                |
| The default navigator width truncated common names                                        | Default width 280px, still resizable                                    | `sidebar-storage.injectable.ts`            |
| Hotbar tiles had no frame, the online LED glowed, and the badge glyph overflowed its disc | 46px tiles in a 3px ring, a flat LED, a 12px glyph in a 16px badge      | `hotbar-*.scss`                            |

## Cluster overview

| Problem                                                                          | Rule                                                                                        | Where                                  |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------- |
| Metric switchers floated above the chart and wrapped                             | One sticky toolbar: node role, time range, CPU/Memory, Ask AI                               | `cluster-overview-toolbar.tsx`         |
| Node counts, metrics source and warnings were not visible at a glance            | Summary chips from the node and event stores; the warning chip scrolls to the warnings card | `cluster-summary.tsx`                  |
| The usage chart was a bar chart pinned to capacity, so low usage was a flat line | Area chart in the usage colour, scaled to the data                                          | `bar-chart.tsx`, `cluster-metrics.tsx` |
| Capacity rings sat in a separate block with an inline warning line               | One Capacity card with CPU, Memory and Pods rings, legends and an Overcommitted chip        | `cluster-pie-charts.tsx`               |
| The warnings list had a sub-header style unlike the other cards                  | Warnings card with a count in its title and an empty state                                  | `cluster-issues.tsx`                   |

Every value shown comes from the cluster's stores and metrics; nothing is a
placeholder.

## Terminal

| Problem                                                         | Rule                                                      | Where         |
| --------------------------------------------------------------- | --------------------------------------------------------- | ------------- |
| Box drawing showed gaps between lines                           | `customGlyphs` draws box and block characters pixel-exact | `terminal.ts` |
| Wide glyphs (Georgian, CJK, some symbols) overlapped neighbours | `rescaleOverlappingGlyphs`                                | `terminal.ts` |
| Default line height clipped descenders in TUIs                  | `lineHeight` 1.15, `letterSpacing` 0                      | `terminal.ts` |
| Roboto Mono at 12px was small next to 16px UI text              | JetBrains Mono, 13px default                              | `vars.ts`     |
| Scrollback was short for long `kubectl` and log output          | 10 000 lines                                              | `terminal.ts` |
| The terminal background differed from the window                | Terminal palette background equals `canvas`               | `palettes.ts` |

## Tables and controls

| Problem                                           | Rule                                                             | Where                                   |
| ------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------- |
| The selected-row bar was 4px                      | 2px                                                              | `table.scss`                            |
| Tab strip and dock tabs used body text size       | Control size (`--font-size-control`)                             | `cluster-tabs.module.scss`, `dock.scss` |
| Cluster tabs were rounded pills of variable width | Square tabs up to 300px with a 2px accent line on the active one | `cluster-tabs.module.scss`              |
| Thick, always-visible scrollbars                  | 10px track, inset thumb                                          | `app.scss`                              |

## Editor, dialogs and light theme

| Problem                                                                          | Rule                                                  | Where                        |
| -------------------------------------------------------------------------------- | ----------------------------------------------------- | ---------------------------- |
| The YAML editor used `vs-dark`, a different background from the window           | A Monaco theme generated from the palette             | `prolens-dark.injectable.ts` |
| Wizard and dialog headers hard-coded white text, unreadable in the light theme   | Headers use the theme's strong text colour            | `wizard.scss`, `dialog.scss` |
| Default buttons hard-coded white text on a grey that is light in the light theme | Text from the theme; white only on primary and accent | `button.scss`                |
| Select option focus was a saturated blue                                         | Neutral hover fill                                    | `select.scss`                |
| Table hover and selection were accent-tinted                                     | Neutral `surfaceActive`, accent only as the 2px bar   | `create-theme.ts`            |
| The light palette was blue-tinted and unrelated to the dark one                  | Neutral greys mirroring the dark palette's slots      | `palettes.ts`                |
| False conditions were a dimmed fill, illegible on dark                           | Outlined in the error colour                          | `drawer-item.scss`           |
| Detail metric tabs were large boxed buttons                                      | Control size, compact padding                         | `resource-metrics.scss`      |

## Welcome page and icons

| Problem                                                                                                                                                     | Rule                                                                     | Where                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------- |
| Welcome actions were bare links with a stray chevron, reachable only by mouse                                                                               | Framed rows with a chevron at the edge; `role="button"`, Enter and Space | `welcome.tsx`, `welcome.scss` |
| The Helm SVG embedded `.cls-1 { fill: #fff }`, and the logo SVG `.cls-1 { fill: none !important }`; inlined together, the logo's rule blanked the Helm icon | No embedded styles in icon assets; the logo's rule renamed               | `helm.svg`, `logo-lens.svg`   |
| The active hotbar tile had a near-white ring                                                                                                                | Accent ring, like the active tab and selected row                        | `hotbar-icon.module.scss`     |
