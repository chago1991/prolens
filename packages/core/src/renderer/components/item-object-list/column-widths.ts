/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/** Columns that keep their own fixed layout and never get a resize handle. */
export const nonResizableColumnIds: ReadonlySet<string> = new Set(["checkbox", "logs", "menu"]);

/** The narrowest a resized column may become, in pixels. */
export const minColumnWidth = 40;

/** The widest a column is auto-fitted to, in pixels. */
export const maxAutoFitWidth = 800;

/** The width of a column that has none of its own in a table with fixed widths, such as a newly added one. */
export const defaultColumnWidth = 150;

/** Extra room an auto-fitted header cell keeps for its sort icon. */
export const sortIconSpace = 24;

export const isResizableColumnId = (columnId: string | undefined): columnId is string =>
  !!columnId && !nonResizableColumnIds.has(columnId);

/** The CSS custom property holding a column's width; ids may hold any character. */
export const columnWidthVariable = (columnId: string) => `--column-width-${columnId.replace(/[^a-zA-Z0-9_-]/g, "_")}`;

/** Quotes a column id for use inside a `[attr="…"]` selector. */
export const escapeAttributeValue = (value: string) => value.replace(/["\\]/g, "\\$&");

export const clampColumnWidth = (width: number, max = Number.POSITIVE_INFINITY) =>
  Math.min(max, Math.max(minColumnWidth, Math.round(width)));

/**
 * Keeps only the widths of columns the table still has, so that a removed or
 * renamed column does not linger in storage. Returns undefined when none is left.
 */
export function pruneColumnWidths(
  widths: Iterable<readonly [string, number]>,
  knownColumnIds: ReadonlySet<string>,
): Record<string, number> | undefined {
  const kept = Object.fromEntries(
    Array.from(widths).filter(
      ([columnId, width]) => knownColumnIds.has(columnId) && Number.isFinite(width) && width > 0,
    ),
  );

  return Object.keys(kept).length > 0 ? kept : undefined;
}

export interface HeaderCellMeasure {
  readonly id?: string;
  readonly width: number;
}

/**
 * The width of a table with fixed column widths, below which it scrolls
 * sideways: each column at its width (the default for one without), the
 * non-resizable cells (checkbox, menu) as measured.
 */
export function computeTableMinWidth(
  cells: readonly HeaderCellMeasure[],
  widthOf: (columnId: string) => number | undefined,
  horizontalPadding = 0,
): number {
  return Math.ceil(
    cells.reduce((total, { id, width }) => {
      const fixed = id ? widthOf(id) : undefined;

      if (fixed !== undefined) return total + fixed;
      if (isResizableColumnId(id)) return total + defaultColumnWidth;

      return total + width;
    }, horizontalPadding),
  );
}
