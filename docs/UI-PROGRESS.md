# UI Progress

The areas of the Lens-style redesign and what each covers. The rules behind
them are in [`UI-AUDIT.md`](./UI-AUDIT.md) and the tokens in
[`DESIGN-SYSTEM.md`](./DESIGN-SYSTEM.md). This list is a working checklist;
update it with the change that completes or adds an item.

## Done

- [x] Design tokens: type scale, weights, spacing, dimensions, corners on `:root`
- [x] ProLens Dark palette measured against Lens Desktop
- [x] Chart colour tokens in both themes
- [x] Inter UI font with Georgian fallbacks; JetBrains Mono for terminal and editor
- [x] Thin, inset scrollbars
- [x] Navigator: left chevrons, icon column, 29px rows, indent guides, neutral selection, 280px default width
- [x] Hotbar: 46px framed tiles, flat online LED, sized tile glyph and kind badge
- [x] Title bar border, cluster tabs with accent line, status bar sizing
- [x] Cluster overview: toolbar, summary chips, usage area chart, capacity rings with overcommit chip, warnings card
- [x] Drawer header, radio and tree selection, table selection bar
- [x] Terminal: glyph rendering, line height, scrollback, cursor, palette
- [x] Visual regression script and procedure
- [x] Light theme: neutral palette following the dark theme's structure
- [x] Inputs, selects and buttons at `--control-height` and the control font size; neutral option highlight
- [x] Table header weight and height; neutral row hover and selection
- [x] YAML editor: `prolens-dark` Monaco theme from the palette; compact editor toolbar
- [x] Dialog and wizard headers on theme text colours
- [x] Page sub-tabs: control size, 2px indicator on the active tab only
- [x] Details drawer: compact metric tabs, readable False/Unknown conditions
- [x] Preferences: neutral segmented control
- [x] Welcome page: framed, keyboard-reachable action rows; title and copy on the type scale
- [x] Icon review: navigator glyphs match the Lens set at one size; SVG assets carry no page-global styles; active hotbar ring in the accent colour

## Remaining

- [ ] NEW and PREMIUM style badges in the navigator
- [ ] Context menus and notifications against Lens (not yet measured)
- [ ] Resource tables: column menu and resizing affordances
