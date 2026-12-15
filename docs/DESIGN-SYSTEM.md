# Design System

ProLens follows the visual language of Lens Desktop: dense, neutral dark
surfaces, a single blue accent, and colour reserved for state. This document
lists the tokens and the rules for using them. How the four styling systems fit
together is in [`styling.md`](./styling.md); read it first.

## Where tokens live

| Kind                                    | Source                                                            | Read as                                |
| --------------------------------------- | ----------------------------------------------------------------- | -------------------------------------- |
| Colours                                 | `packages/core/src/renderer/themes/prolens/palettes.ts`           | `var(--<LensColorName>)`               |
| Colour mapping                          | `packages/core/src/renderer/themes/prolens/create-theme.ts`       | —                                      |
| Type, spacing, dimensions, corners      | `:root` block of `packages/core/src/renderer/components/app.scss` | `var(--font-size)`, `var(--space-3)` … |
| User appearance (accent, density, size) | `packages/core/src/features/theme/customization/`                 | overrides the `:root` values           |
| Terminal and editor fonts               | `packages/core/src/common/vars.ts`                                | preferences defaults                   |

A palette is a small set of semantic slots (`canvas`, `surfaceRaised`,
`border`, `text`, `accent`, …). `create-theme.ts` maps them onto every
`LensColorName`, so a new theme only fills in a palette. Do not hard-code a hex
value in a stylesheet: add a slot or reuse a `LensColorName`.

Custom properties must not use the names of Tailwind theme variables
(`--font-weight-*`, `--radius-*`, `--spacing`, `--text-*`), because Tailwind v4
reads and overrides them. The tokens below use `--weight-*` and `--corner-*`
for that reason.

## Colour (ProLens Dark)

| Slot            | Value     | Used for                                                  |
| --------------- | --------- | --------------------------------------------------------- |
| `canvas`        | `#191a1c` | window, navigator, hotbar, tab bar                        |
| `surfaceRaised` | `#1f2123` | title bar, cards, toolbar, chips, active tab, hotbar tile |
| `surfaceHover`  | `#232427` | row hover                                                 |
| `surfaceActive` | `#282a2d` | selected navigator row, selected table row                |
| `border`        | `#2d2e31` | card, tab and divider borders                             |
| `borderFaint`   | `#262729` | edges of a selected row                                   |
| `borderStrong`  | `#414348` | input and select borders, scrollbar thumb                 |
| `textStrong`    | `#f1f3f5` | titles, selected row, active tab                          |
| `text`          | `#abacae` | body, navigator rows, table cells                         |
| `textMuted`     | `#8a8c90` | captions, placeholders, axis labels                       |
| `accent`        | `#3d90ce` | links, focus, status bar, primary button                  |
| `success`       | `#4caf50` | running, ready, requests series                           |
| `warning`       | `#ff9800` | pending, overcommitted                                    |
| `error`         | `#ce3933` | failed, warning chip border                               |

Selection is never a saturated fill. A selected row uses `surfaceActive` with
`textStrong`; the accent appears only as a thin line (the active tab's top
edge, the table's selected-row bar, the active branch of the navigator's
indent guide).

### Charts

| Token                  | Value     | Series                     |
| ---------------------- | --------- | -------------------------- |
| `chartUsageColor`      | `#c93dce` | usage (line and 20 % fill) |
| `chartRequestsColor`   | `#4caf50` | requests                   |
| `chartLimitsColor`     | `#3d90ce` | limits                     |
| `chartCapacityColor`   | `#4c545f` | allocatable capacity       |
| `pieChartDefaultColor` | `#30353a` | capacity / ring track      |

The light theme defines the same tokens with darker variants for contrast.

## Typography

- **UI font:** Inter (variable, bundled in `renderer/fonts/`, OFL), falling
  back to the system UI font and Noto Sans Georgian for scripts Inter does not
  cover.
- **Monospace:** JetBrains Mono, falling back to SF Mono, Menlo, Consolas.
- Do not set `letter-spacing` on an element that renders a Material Icons
  ligature: the ligature breaks and the icon becomes a blank box.
- Do not enable `tnum` globally: it spaces out hyphens and punctuation in
  names. Opt in on numeric columns only.

| Token                 | Size (default) | Used for                              |
| --------------------- | -------------- | ------------------------------------- |
| `--font-size-badge`   | 11 px          | NEW / PREMIUM badges, uppercase       |
| `--font-size-caption` | 12 px          | chart axes, timestamps                |
| `--font-size-control` | 14 px          | buttons, chips, selects, tabs, legend |
| `--font-size`         | 16 px          | navigator, tables, body               |
| `--font-size-section` | 20 px          | ring titles                           |
| `--font-size-title`   | 22 px          | card titles                           |

All sizes derive from `--font-size`, so the appearance preference scales them
together. Weights: regular 400, `--weight-medium` 500, `--weight-semibold`
600. Line height `--line-height-ui` 1.3.

## Spacing and dimensions

| Token         | Value | Token                  | Value |
| ------------- | ----- | ---------------------- | ----- |
| `--space-1`   | 4 px  | `--main-layout-header` | 48 px |
| `--space-2`   | 8 px  | `--tab-bar-height`     | 42 px |
| `--space-3`   | 12 px | `--toolbar-height`     | 52 px |
| `--space-4`   | 16 px | `--nav-row-height`     | 29 px |
| `--space-5`   | 20 px | `--nav-indent`         | 9 px  |
| `--space-6`   | 28 px | `--control-height`     | 31 px |
| `--corner-sm` | 3 px  | `--chip-height`        | 28 px |
| `--corner-md` | 4 px  | `--status-bar-height`  | 24 px |
| `--corner-lg` | 6 px  | `--scrollbar-size`     | 10 px |

Page padding and the gap between dashboard cards are `--space-6`. The hotbar
is 76 px wide with 46 px tiles.

## Components

- **Navigator rows:** chevron on the left, then icon, then label; a 1 px indent
  guide per level in `borderColor`, the branch containing the active page in
  the cluster's colour (`--nav-guide-active-color`).
- **Tabs (cluster):** up to 300 px wide, square corners, 2 px accent line on
  top of the active tab.
- **Cards:** `surfaceRaised`, 1 px `border`, `--corner-md`, title at
  `--font-size-title`.
- **Chips:** `--chip-height`, `surfaceRaised`, 1 px `border`; a warning chip
  uses an `error` border and text.
- **Segmented controls:** the radio group inside a single bordered container,
  the checked segment on `surfaceActive`.
- **Drawers:** neutral header on `contentColor` with a 2 px accent line, not a
  blue fill.
- **Scrollbars:** 10 px track, thumb in `borderStrong` inset by a transparent
  2 px border, `textColorTertiary` on hover.
- **Icons:** Material Icons or the bundled SVG set through `<Icon>`; never
  emoji. Navigator icons are 16px in `textColorTertiary`, strong text on hover
  and on the active row. An SVG asset is inlined into the page, so it must
  not carry a `<style>` block or fixed fills: `<Icon>` colours every shape
  with `currentColor`, and a `<style>` rule inside one asset applies to every
  other inlined SVG that shares its class names.
- **Hotbar:** 46px tiles in a 2px gap and 3px ring; the active tile's ring is
  the accent colour; the kind badge is a 16px disc with a 12px glyph.
- **Welcome page:** a 440px column; actions are framed 48px rows (icon, label,
  chevron at the far edge) that respond to Enter and Space.

- **Buttons:** control font size, medium weight, `--control-height`; the
  default button takes the theme's strong text colour, primary and accent
  buttons white.
- **Selects and inputs:** `--control-height`, `inputControlBorder`,
  `--corner-md`; the focused option is a neutral hover fill, never the accent.
- **Tables:** header row at least 40px, medium weight; hover and selection on
  `surfaceActive`, with the 2px accent bar on the selected row.
- **Page tabs:** control font size, a 2px accent underline on the active tab
  only; hover changes the text colour.
- **Conditions:** a True condition is a filled status badge; False or Unknown
  is an outline in the error colour.

## Light theme

ProLens Light mirrors the dark palette's structure on neutral greys: canvas and
navigator `#f4f4f5`, cards and title bar `#ffffff`, hover `#ececee`, selection
`#e3e4e6`, borders `#dcdde0`/`#c4c6ca`, accent `#2a7ab8` (darker than the
dark theme's for contrast on white). Text on a neutral surface always comes
from the text tokens; `white` is only for text on an accent or status fill.

## YAML editor

ProLens Dark uses the `prolens-dark` Monaco theme
(`renderer/components/monaco-editor/monaco-themes/prolens-dark.injectable.ts`):
the editor on `canvas`, the current line on `surfaceRaised`, keys in a light
accent blue, strings green, numbers amber, comments muted italic. ProLens Light
uses Monaco's `vs`.

## Terminal

xterm runs with JetBrains Mono, `lineHeight` 1.15, `letterSpacing` 0,
`customGlyphs` (pixel-exact box drawing and block elements),
`rescaleOverlappingGlyphs` (wide glyphs such as Georgian or CJK do not
overlap), a 2 px bar cursor and 10 000 lines of scrollback. ANSI colours come
from the palette's `terminal` entry, so TUIs (k9s, vim, Claude Code, Codex)
match the rest of the window.
