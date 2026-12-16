/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

import { fireEvent, render } from "@testing-library/react";
import { TableCell } from "../../table";
import {
  clampColumnWidth,
  columnWidthVariable,
  computeTableMinWidth,
  defaultColumnWidth,
  maxAutoFitWidth,
  minColumnWidth,
  pruneColumnWidths,
} from "../column-widths";
import { NonInjectedItemListLayoutContent } from "../content";

import type { ItemObject } from "@freelensapp/list-layout";

import type { StorageLayer } from "../../../utils/storage-helper";
import type { ItemListLayoutContentProps } from "../content";

const makeStorage = () => {
  let state: Record<string, any> = {};

  return {
    get: () => state,
    set: (value: any) => {
      state = value;
    },
    reset: () => {
      state = {};
    },
    merge: (value: Record<string, any>) => {
      state = { ...state, ...value };
    },
    isDefaultValue: () => false,
  } as unknown as StorageLayer<Record<string, any>>;
};

type StubStore = {
  pickOnlySelected: (items: ItemObject[]) => ItemObject[];
  isLoaded: boolean;
  failedLoading: boolean;
  getTotalCount: () => number;
  isSelected: (item: ItemObject) => boolean;
  toggleSelection: (item: ItemObject) => void;
  isSelectedAll: (items: ItemObject[]) => boolean;
  toggleSelectionAll: (enabledItems: ItemObject[]) => void;
  removeItems: (selectedItems: ItemObject[]) => Promise<void>;
  readonly selectedItems: ItemObject[];
};

const baseProps: ItemListLayoutContentProps<ItemObject, boolean> & {
  columnResizeStorage: StorageLayer<Record<string, any>>;
  columnOrderStorage: StorageLayer<Record<string, any>>;
  activeTheme: any;
  pageFiltersStore: any;
  openConfirmDialog: any;
  toggleTableColumnVisibility: any;
  isTableColumnHidden: any;
  store: StubStore;
} = {
  getFilters: () => [],
  tableId: "table-1",
  className: "",
  getItems: () => [],
  store: {
    pickOnlySelected: (items) => items,
    isLoaded: true,
    failedLoading: false,
    getTotalCount: () => 0,
    isSelected: () => false,
    toggleSelection: () => {},
    isSelectedAll: () => false,
    toggleSelectionAll: () => {},
    removeItems: async () => {},
    selectedItems: [],
  },
  getIsReady: () => true,
  renderTableContents: () => [],
  renderTableHeader: [],
  columnResizeStorage: makeStorage(),
  columnOrderStorage: makeStorage(),
  activeTheme: { get: () => ({ type: "light" }) },
  pageFiltersStore: {},
  openConfirmDialog: vi.fn(),
  toggleTableColumnVisibility: vi.fn(),
  isTableColumnHidden: vi.fn(),
  copyClassNameFromHeadCells: false,
  isConfigurable: false,
};

const create = (overrides: Partial<typeof baseProps> = {}) =>
  new NonInjectedItemListLayoutContent({ ...baseProps, ...overrides }) as any;

const withTable = (component: any, headerIds: string[]) => {
  const table = document.createElement("div");

  table.innerHTML = `<div class="TableHead">${headerIds
    .map((id) => `<div class="TableCell" id="${id}"></div>`)
    .join("")}</div>`;
  component.tableRef = { current: table };

  return table;
};

describe("column width helpers", () => {
  it("clamps widths to the minimum and an optional maximum", () => {
    expect(clampColumnWidth(5)).toBe(minColumnWidth);
    expect(clampColumnWidth(123.4)).toBe(123);
    expect(clampColumnWidth(5000, maxAutoFitWidth)).toBe(maxAutoFitWidth);
  });

  it("makes a valid CSS variable name from any column id", () => {
    expect(columnWidthVariable("controlled by/x")).toBe("--column-width-controlled_by_x");
  });

  it("prunes widths of unknown columns and invalid values", () => {
    expect(
      pruneColumnWidths(
        [
          ["name", 200],
          ["gone", 100],
          ["age", Number.NaN],
        ],
        new Set(["name", "age"]),
      ),
    ).toEqual({ name: 200 });
    expect(pruneColumnWidths([["gone", 100]], new Set(["name"]))).toBeUndefined();
  });

  it("computes the table's minimum width from fixed, flexible and non-resizable cells", () => {
    const cells = [{ id: "checkbox", width: 32 }, { id: "name", width: 500 }, { id: "age", width: 300 }, { width: 55 }];

    expect(computeTableMinWidth(cells, (id) => (id === "name" ? 250 : undefined), 16)).toBe(
      16 + 32 + 250 + defaultColumnWidth + 55,
    );
  });
});

describe("column resizing", () => {
  it("loads saved pixel widths, ignoring invalid ones", () => {
    const storage = makeStorage();

    storage.set({ "table-1": { colA: 180, colB: -1, colC: Number.NaN } });

    const component = create({ columnResizeStorage: storage });

    expect(component.columnWidths.get("colA")).toBe(180);
    expect(component.columnWidths.has("colB")).toBe(false);
    expect(component.columnWidths.has("colC")).toBe(false);
  });

  it("keeps tables independent", () => {
    const storage = makeStorage();

    storage.set({ "table-1": { colA: 180 }, "table-2": { colA: 90 } });

    expect(create({ columnResizeStorage: storage }).columnWidths.get("colA")).toBe(180);
    expect(create({ columnResizeStorage: storage, tableId: "table-2" }).columnWidths.get("colA")).toBe(90);
  });

  it("updates the width variable once per frame while dragging and persists only on mouseup", () => {
    const storage = makeStorage();
    const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 1);

    storage.set({ "table-1": { colA: 200 } });

    const component = create({
      columnResizeStorage: storage,
      renderTableHeader: [{ id: "colA" }, { id: "colB" }],
    });
    const table = withTable(component, ["colA", "colB"]);
    const set = vi.spyOn(storage, "set");

    component.handleResizeStart("colA", new MouseEvent("mousedown", { clientX: 100 }));
    component.handleResizeMove(new MouseEvent("mousemove", { clientX: 130 }));
    component.handleResizeMove(new MouseEvent("mousemove", { clientX: 150 }));

    expect(raf).toHaveBeenCalledTimes(1);
    expect(set).not.toHaveBeenCalled();
    expect(document.body.classList.contains("column-resizing")).toBe(true);

    (raf.mock.calls[0][0] as FrameRequestCallback)(0);
    expect(table.style.getPropertyValue(columnWidthVariable("colA"))).toBe("250px");

    component.handleResizeEnd();

    expect(storage.get()["table-1"]).toEqual({ colA: 250, colB: minColumnWidth }); // colB frozen as measured
    expect(component.columnWidths.get("colA")).toBe(250);
    expect(document.body.classList.contains("column-resizing")).toBe(false);
    raf.mockRestore();
  });

  it("fixes every other column at its on-screen width and never changes it while one is resized", () => {
    const storage = makeStorage();
    const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callback(0);

      return 1;
    });
    const component = create({
      columnResizeStorage: storage,
      renderTableHeader: [{ id: "checkbox" }, { id: "colA" }, { id: "colB" }, { id: "colC" }],
    });
    const table = withTable(component, ["checkbox", "colA", "colB", "colC"]);
    const onScreen: Record<string, number> = { checkbox: 32, colA: 120.4, colB: 300, colC: 85 };

    for (const cell of Array.from(table.querySelectorAll<HTMLElement>(".TableCell"))) {
      cell.getBoundingClientRect = () => ({ width: onScreen[cell.id] }) as DOMRect;
    }

    const widthOf = (id: string) => table.style.getPropertyValue(columnWidthVariable(id));

    expect(component.columnFlex("colB", "2 0")).toBe("2 0"); // flexible until the first resize

    component.handleResizeStart("colB", new MouseEvent("mousedown", { clientX: 500 }));

    expect(component.columnFlex("colB", "2 0")).toBe(
      `0 0 var(${columnWidthVariable("colB")}, ${defaultColumnWidth}px)`,
    );
    expect(component.columnFlex("checkbox", "0 0 32px")).toBe("0 0 32px");

    for (const clientX of [600, 350, 900]) {
      component.handleResizeMove(new MouseEvent("mousemove", { clientX }));
      expect([widthOf("colA"), widthOf("colC")]).toEqual(["120px", "85px"]);
    }

    component.handleResizeEnd();

    expect(storage.get()["table-1"]).toEqual({ colA: 120, colB: 700, colC: 85 });
    raf.mockRestore();
  });

  it("enforces the minimum width while dragging", () => {
    const storage = makeStorage();

    storage.set({ "table-1": { colA: 100 } });

    const component = create({ columnResizeStorage: storage, renderTableHeader: [{ id: "colA" }] });

    withTable(component, ["colA"]);
    component.handleResizeStart("colA", new MouseEvent("mousedown", { clientX: 500 }));
    component.handleResizeMove(new MouseEvent("mousemove", { clientX: 0 }));
    component.handleResizeEnd();

    expect(storage.get()["table-1"].colA).toBe(minColumnWidth);
  });

  it("drops widths of removed columns when saving", () => {
    const storage = makeStorage();

    storage.set({ "table-1": { gone: 300, colA: 100 } });

    const component = create({ columnResizeStorage: storage, renderTableHeader: [{ id: "colA" }] });

    component.commitColumnWidth("colA", 150);

    expect(storage.get()["table-1"]).toEqual({ colA: 150 });
  });

  it("resets all widths of the table only", () => {
    const storage = makeStorage();

    storage.set({ "table-1": { colA: 100 }, other: { colA: 90 } });

    const component = create({ columnResizeStorage: storage, renderTableHeader: [{ id: "colA" }] });
    const table = withTable(component, ["colA"]);

    component.applyColumnWidths();
    expect(table.style.getPropertyValue(columnWidthVariable("colA"))).toBe("100px");

    component.resetColumnWidths();

    expect(component.columnWidths.size).toBe(0);
    expect(storage.get()).toEqual({ other: { colA: 90 } });
    expect(table.style.getPropertyValue(columnWidthVariable("colA"))).toBe("");
    expect(table.style.getPropertyValue("--table-min-width")).toBe("");
  });

  it("auto-fits a column to its widest header or row cell", () => {
    const storage = makeStorage();
    const component = create({ columnResizeStorage: storage, renderTableHeader: [{ id: "colA" }] });
    const table = withTable(component, ["colA"]);

    table.insertAdjacentHTML(
      "beforeend",
      `<div class="TableRow"><div class="TableCell" data-column-id="colA" style="flex: 2 0 0%"></div></div>`,
    );

    const [head, row] = Array.from(table.querySelectorAll<HTMLElement>(".TableCell"));

    head.getBoundingClientRect = () => ({ width: 50 }) as DOMRect;
    row.getBoundingClientRect = () => ({ width: row.style.width === "max-content" ? 312.2 : 10 }) as DOMRect;

    component.autoFitColumn("colA");

    expect(component.columnWidths.get("colA")).toBe(313);
    expect(row.style.flex).toBe("2 0 0%");
    expect(row.style.width).toBe("");
    expect(storage.get()["table-1"]).toEqual({ colA: 313 });
  });
});

describe("resize handle", () => {
  it("starts a resize without sorting, and auto-fits on double-click", () => {
    const sort = vi.fn();
    const onResizeStart = vi.fn();
    const onResizeReset = vi.fn();
    const { container } = render(
      <TableCell
        id="colA"
        sortBy="colA"
        _sort={sort}
        resizable
        onResizeStart={onResizeStart}
        onResizeReset={onResizeReset}
      >
        Name
      </TableCell>,
    );
    const handle = container.querySelector(".resize-handle")!;

    expect(fireEvent.mouseDown(handle, { button: 0 })).toBe(false); // default prevented: no text selection
    fireEvent.mouseUp(window);
    fireEvent.click(handle);
    fireEvent.doubleClick(handle);

    expect(onResizeStart).toHaveBeenCalledTimes(1);
    expect(onResizeReset).toHaveBeenCalledTimes(1);
    expect(sort).not.toHaveBeenCalled();
  });

  it("shows the full text of a cut-off cell as its tooltip", () => {
    const { container } = render(<TableCell>a very long value</TableCell>);
    const cell = container.querySelector<HTMLElement>(".TableCell")!;
    const text = cell.querySelector<HTMLElement>(".text")!;

    Object.defineProperty(text, "scrollWidth", { value: 300 });
    Object.defineProperty(text, "clientWidth", { value: 100 });
    fireEvent.mouseEnter(cell);

    expect(cell.title).toBe("a very long value");
  });
});
