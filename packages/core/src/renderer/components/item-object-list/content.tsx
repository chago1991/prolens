/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./item-list-layout.scss";

import { Spinner } from "@freelensapp/spinner";
import { cssNames, isDefined, isReactNode, noop, prevDefault, stopPropagation } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import autoBindReact from "auto-bind/react";
import { action, observable, observableRef, runInAction } from "mobx";
import { Observer, observer } from "mobx-react";
import React from "react";
import isTableColumnHiddenInjectable from "../../../features/user-preferences/common/is-table-column-hidden.injectable";
import toggleTableColumnVisibilityInjectable from "../../../features/user-preferences/common/toggle-table-column-visibility.injectable";
import activeThemeInjectable from "../../themes/active.injectable";
import { AddRemoveButtons } from "../add-remove-buttons";
import { Checkbox } from "../checkbox";
import openConfirmDialogInjectable from "../confirm-dialog/open.injectable";
import { MenuItem } from "../menu";
import { MenuActions } from "../menu/menu-actions";
import { NoItems } from "../no-items";
import { Table, TableCell, TableHead, TableRow } from "../table";
import { effectiveColumnOrder, isCustomColumnOrder, moveColumn } from "./column-order";
import columnOrderStorageInjectable from "./column-order-storage/storage.injectable";
import columnResizeStorageInjectable from "./column-resize-storage/storage.injectable";
import {
  clampColumnWidth,
  columnWidthVariable,
  computeTableMinWidth,
  defaultColumnWidth,
  escapeAttributeValue,
  isResizableColumnId,
  maxAutoFitWidth,
  pruneColumnWidths,
  sortIconSpace,
} from "./column-widths";
import pageFiltersStoreInjectable from "./page-filters/store.injectable";

import type { ItemObject, TableCellProps } from "@freelensapp/list-layout";
import type { IClassName, StrictReactNode } from "@freelensapp/utilities";

import type { IComputedValue } from "mobx";

import type { IsTableColumnHidden } from "../../../features/user-preferences/common/is-table-column-hidden.injectable";
import type { ToggleTableColumnVisibility } from "../../../features/user-preferences/common/toggle-table-column-visibility.injectable";
import type { LensTheme } from "../../themes/lens-theme";
import type { StorageLayer } from "../../utils/storage-helper";
import type { AddRemoveButtonsProps } from "../add-remove-buttons";
import type { ConfirmDialogParams } from "../confirm-dialog";
import type { OpenConfirmDialog } from "../confirm-dialog/open.injectable";
import type { TableProps, TableRowProps, TableSortCallbacks } from "../table";
import type { ColumnOrderStorageState } from "./column-order-storage/storage.injectable";
import type { ColumnResizeStorageState } from "./column-resize-storage/storage.injectable";
import type { ItemListStore } from "./list-layout";
import type { Filter, PageFiltersStore } from "./page-filters/store";

interface ResizeState {
  readonly columnId: string;
  readonly startX: number;
  readonly startWidth: number;
  readonly handle: HTMLElement | null;
  width: number;
  frame: number | null;
}

export interface ItemListLayoutContentProps<Item extends ItemObject, PreLoadStores extends boolean> {
  getFilters: () => Filter[];
  tableId?: string;
  className: IClassName;
  getItems: () => Item[];
  store: ItemListStore<Item, PreLoadStores>;
  getIsReady: () => boolean; // show loading indicator while not ready
  isSelectable?: boolean; // show checkbox in rows for selecting items
  isConfigurable?: boolean;
  copyClassNameFromHeadCells?: boolean;
  sortingCallbacks?: TableSortCallbacks<Item>;
  tableProps?: Partial<TableProps<Item>>; // low-level table configuration
  renderTableHeader?: (TableCellProps | undefined | null)[];
  renderTableContents: (item: Item) => (StrictReactNode | TableCellProps)[];
  renderItemMenu?: (item: Item, store: ItemListStore<Item, PreLoadStores>) => StrictReactNode;
  customizeTableRowProps?: (item: Item) => Partial<TableRowProps<Item>>;
  addRemoveButtons?: Partial<AddRemoveButtonsProps>;
  virtual?: boolean;

  // item details view
  hasDetailsView?: boolean;
  detailsItem?: Item;
  onDetails?: (item: Item) => void;

  // other
  customizeRemoveDialog?: (selectedItems: Item[]) => Partial<ConfirmDialogParams>;

  spinnerTestId?: string;

  /**
   * Message to display when a store failed to load
   *
   * @default "Failed to load items"
   */
  failedToLoadMessage?: StrictReactNode;
}

interface Dependencies {
  activeTheme: IComputedValue<LensTheme>;
  pageFiltersStore: PageFiltersStore;
  openConfirmDialog: OpenConfirmDialog;
  toggleTableColumnVisibility: ToggleTableColumnVisibility;
  isTableColumnHidden: IsTableColumnHidden;
  columnResizeStorage: StorageLayer<ColumnResizeStorageState>;
  columnOrderStorage: StorageLayer<ColumnOrderStorageState>;
}

interface ColumnDrag {
  readonly columnId: string;
  readonly targetId?: string;
  readonly placement?: "before" | "after";
}

/** The flex order of the row menu cell: after every column. */
const lastColumnOrder = 100_000;

/** The key a header cell is ordered by: its id, or its position for a cell without one. */
const columnKeyOf = (cell: TableCellProps | null | undefined, index: number) => cell?.id ?? `#${index}`;

@observer
export class NonInjectedItemListLayoutContent<
  Item extends ItemObject,
  PreLoadStores extends boolean,
> extends React.Component<ItemListLayoutContentProps<Item, PreLoadStores> & Dependencies> {
  private resizeState: ResizeState | null = null;
  private tableRef = React.createRef<HTMLDivElement>();
  /** The width variables last written to the table element, to remove stale ones. */
  private appliedWidthVariables = new Set<string>();

  /** Pixel widths of resized columns, by column id. Changes only when a resize starts or ends. */
  @observable private accessor columnWidths = new Map<string, number>();
  @observable private accessor savedColumnOrder: string[] | undefined = undefined;
  @observable private accessor columnDrag: ColumnDrag | null = null;

  // mobx-react 9 forbids reading this.props inside a derivation. getRow/getTableRow
  // (and the showColumn they call) are invoked from foreign derivations — the inner
  // <Observer> render prop and the <Table> row renderer — so they read props from
  // this observable snapshot, refreshed on every update, instead of this.props.
  @observableRef private accessor observableProps: Readonly<
    ItemListLayoutContentProps<Item, PreLoadStores> & Dependencies
  >;

  constructor(props: ItemListLayoutContentProps<Item, PreLoadStores> & Dependencies) {
    super(props);
    this.observableProps = props;
    autoBindReact(this);
    this.loadSavedColumnWidths();
    this.savedColumnOrder = props.tableId ? props.columnOrderStorage.get()[props.tableId] : undefined;
  }

  /**
   * The flex `order` of each column, by its key. Header and row cells are
   * laid out by the same orders, so that a reordered column stays aligned
   * without the cells being rendered in another order.
   */
  private columnOrders(renderTableHeader: ItemListLayoutContentProps<Item, PreLoadStores>["renderTableHeader"]) {
    const defaults = (renderTableHeader ?? []).map((cell, index) => columnKeyOf(cell, index));
    const order = effectiveColumnOrder(this.savedColumnOrder, defaults);

    return { defaults, order, positions: new Map(order.map((key, index) => [key, index + 1])) };
  }

  @action
  private saveColumnOrder(order: string[] | undefined) {
    const { tableId, columnOrderStorage } = this.props;

    this.savedColumnOrder = order;

    if (!tableId) return;

    const state = { ...columnOrderStorage.get() };

    if (order) state[tableId] = order;
    else delete state[tableId];

    columnOrderStorage.set(state);
  }

  private columnDragProps(columnId: string) {
    const drag = this.columnDrag;

    return {
      draggable: true,
      className: cssNames({
        columnDragging: drag?.columnId === columnId,
        columnDropBefore: drag?.targetId === columnId && drag.placement === "before",
        columnDropAfter: drag?.targetId === columnId && drag.placement === "after",
      }),
      onDragStart: action((event: React.DragEvent<HTMLDivElement>) => {
        if (this.resizeState || (event.target as HTMLElement).classList?.contains("resize-handle")) {
          event.preventDefault();

          return;
        }

        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", columnId);
        this.columnDrag = { columnId };
      }),
      onDragOver: action((event: React.DragEvent<HTMLDivElement>) => {
        const current = this.columnDrag;

        if (!current || current.columnId === columnId) return;

        event.preventDefault();
        event.dataTransfer.dropEffect = "move";

        const box = event.currentTarget.getBoundingClientRect();
        const placement = event.clientX < box.left + box.width / 2 ? "before" : "after";

        if (current.targetId !== columnId || current.placement !== placement) {
          this.columnDrag = { columnId: current.columnId, targetId: columnId, placement };
        }
      }),
      onDrop: action((event: React.DragEvent<HTMLDivElement>) => {
        const current = this.columnDrag;

        event.preventDefault();
        this.columnDrag = null;

        if (!current?.targetId || !current.placement) return;

        const { order } = this.columnOrders(this.props.renderTableHeader);

        this.saveColumnOrder(moveColumn(order, current.columnId, current.targetId, current.placement));
      }),
      onDragEnd: action(() => {
        this.columnDrag = null;
      }),
    };
  }

  componentDidMount() {
    this.applyColumnWidths();
  }

  componentDidUpdate() {
    this.observableProps = this.props;
    this.applyColumnWidths();
  }

  componentWillUnmount() {
    this.stopResizing();
  }

  @action
  private loadSavedColumnWidths() {
    const { tableId, columnResizeStorage } = this.props;

    if (!tableId) return;

    for (const [columnId, width] of Object.entries(columnResizeStorage.get()[tableId] ?? {})) {
      if (Number.isFinite(width) && width > 0) {
        this.columnWidths.set(columnId, clampColumnWidth(width));
      }
    }
  }

  /**
   * The flex of a column's cells. Once a table has widths, every resizable
   * column is fixed to its own width variable and nothing stretches or
   * shrinks; until then the view's own flex shares the space out.
   */
  private columnFlex(columnId: string | undefined, fallback: React.CSSProperties["flex"]) {
    return this.columnWidths.size > 0 && isResizableColumnId(columnId)
      ? `0 0 var(${columnWidthVariable(columnId)}, ${defaultColumnWidth}px)`
      : fallback;
  }

  /**
   * Fixes every visible resizable column at the width it has on screen, so
   * that resizing one column leaves all others exactly as they are.
   * Returns the widths, including those of columns already fixed.
   */
  private freezeColumnWidths() {
    const head = this.tableRef.current?.querySelector<HTMLElement>(".TableHead");
    const frozen = new Map(this.columnWidths);

    for (const cell of Array.from(head?.children ?? []) as HTMLElement[]) {
      if (isResizableColumnId(cell.id) && !frozen.has(cell.id)) {
        frozen.set(cell.id, clampColumnWidth(cell.getBoundingClientRect().width));
      }
    }

    if (frozen.size !== this.columnWidths.size) {
      // Write the variables before the render that switches the cells to them.
      runInAction(() => {
        this.columnWidths = frozen;
      });
      this.applyColumnWidths();
    }

    return frozen;
  }

  private headerCell(columnId: string) {
    return this.tableRef.current?.querySelector<HTMLElement>(
      `.TableHead .TableCell[id="${escapeAttributeValue(columnId)}"]`,
    );
  }

  /**
   * Writes every resized column's width, and the table's minimum width, to
   * CSS variables on the table element. The cells read them, so a width
   * changes without React rendering any row.
   */
  private applyColumnWidths(live?: { columnId: string; width: number }) {
    const element = this.tableRef.current;

    if (!element) return;

    const widthOf = (columnId: string) => (live?.columnId === columnId ? live.width : this.columnWidths.get(columnId));
    const written = new Set<string>();

    for (const columnId of this.columnWidths.keys()) {
      const variable = columnWidthVariable(columnId);

      element.style.setProperty(variable, `${widthOf(columnId)}px`);
      written.add(variable);
    }

    for (const variable of this.appliedWidthVariables) {
      if (!written.has(variable)) element.style.removeProperty(variable);
    }

    this.appliedWidthVariables = written;

    const head = element.querySelector<HTMLElement>(".TableHead");

    if (!head || this.columnWidths.size === 0) {
      element.style.removeProperty("--table-min-width");

      return;
    }

    const headStyle = window.getComputedStyle(head);
    const padding = (parseFloat(headStyle.paddingLeft) || 0) + (parseFloat(headStyle.paddingRight) || 0);
    const cells = Array.from(head.children as HTMLCollectionOf<HTMLElement>).map((cell) => ({
      id: cell.id || undefined,
      width: cell.offsetWidth,
    }));

    element.style.setProperty("--table-min-width", `${computeTableMinWidth(cells, widthOf, padding)}px`);
  }

  /** Saves the widths of the table's columns, dropping those of columns it no longer has. */
  private persistColumnWidths() {
    const { tableId, columnResizeStorage, renderTableHeader = [] } = this.props;

    if (!tableId) return;

    const known = new Set(renderTableHeader.map((cell) => cell?.id).filter(isDefined));
    const widths = pruneColumnWidths(this.columnWidths, known);
    const state = { ...columnResizeStorage.get() };

    if (widths) state[tableId] = widths;
    else delete state[tableId];

    columnResizeStorage.set(state);
  }

  @action
  private commitColumnWidth(columnId: string, width: number | undefined) {
    if (width === undefined) this.columnWidths.delete(columnId);
    else this.columnWidths.set(columnId, clampColumnWidth(width));

    this.applyColumnWidths();
    this.persistColumnWidths();
  }

  @action
  resetColumnWidths() {
    this.columnWidths.clear();
    this.applyColumnWidths();
    this.persistColumnWidths();
  }

  /** Fits a column to the widest of its header and rendered cells (a virtual list renders only those in view). */
  private autoFitColumn(columnId: string) {
    const element = this.tableRef.current;

    if (!element) return;

    const escaped = escapeAttributeValue(columnId);
    const cells = Array.from(
      element.querySelectorAll<HTMLElement>(
        `.TableHead .TableCell[id="${escaped}"], .TableRow .TableCell[data-column-id="${escaped}"]`,
      ),
    );

    if (cells.length === 0) return;

    const saved = cells.map(({ style }) => [style.flex, style.width, style.maxWidth] as const);

    // Set every cell first, then read: one layout for all of them.
    for (const { style } of cells) {
      style.flex = "0 0 auto";
      style.width = "max-content";
      style.maxWidth = "none";
    }

    const widest = Math.max(
      ...cells.map((cell) => cell.getBoundingClientRect().width + (cell.closest(".TableHead") ? sortIconSpace : 0)),
    );

    cells.forEach(({ style }, index) => {
      [style.flex, style.width, style.maxWidth] = saved[index];
    });

    if (widest > 0) {
      this.freezeColumnWidths();
      this.commitColumnWidth(columnId, clampColumnWidth(Math.ceil(widest), maxAutoFitWidth));
    }
  }

  private handleResizeStart(columnId: string, event: MouseEvent) {
    if (!this.headerCell(columnId) || this.resizeState) return;

    // The only render of a resize, and only the first in a table: every column becomes fixed.
    const startWidth = this.freezeColumnWidths().get(columnId) ?? defaultColumnWidth;
    const handle = event.target instanceof HTMLElement ? event.target : null;

    this.resizeState = { columnId, startX: event.clientX, startWidth, handle, width: startWidth, frame: null };
    handle?.classList.add("active");

    document.addEventListener("mousemove", this.handleResizeMove);
    document.addEventListener("mouseup", this.handleResizeEnd);
    window.addEventListener("blur", this.handleResizeEnd);
    document.body.classList.add("column-resizing");
  }

  private handleResizeMove(event: MouseEvent) {
    const state = this.resizeState;

    if (!state) return;

    event.preventDefault();
    state.width = clampColumnWidth(state.startWidth + event.clientX - state.startX);

    // At most one style write per frame, however often the mouse moves.
    state.frame ??= requestAnimationFrame(() => {
      state.frame = null;
      this.applyColumnWidths({ columnId: state.columnId, width: state.width });
    });
  }

  private handleResizeEnd() {
    const state = this.resizeState;

    this.stopResizing();

    if (state) this.commitColumnWidth(state.columnId, state.width);
  }

  private stopResizing() {
    const state = this.resizeState;

    if (state?.frame != null) cancelAnimationFrame(state.frame);

    state?.handle?.classList.remove("active");
    this.resizeState = null;
    document.removeEventListener("mousemove", this.handleResizeMove);
    document.removeEventListener("mouseup", this.handleResizeEnd);
    window.removeEventListener("blur", this.handleResizeEnd);
    document.body.classList.remove("column-resizing");
  }

  // Plain getter (not @computed): reads this.props, which mobx-react 9 forbids
  // inside a derivation. Read from render, reactivity is preserved by the
  // observer render reaction.
  get failedToLoad() {
    return this.props.store.failedLoading;
  }

  renderRow(item: Item) {
    return this.getTableRow(item);
  }

  getTableRow(item: Item) {
    // Read from observableProps: this method is called from the <Table> row
    // renderer and the <Observer> below, which are derivations other than this
    // component's own render, where mobx-react 9 forbids reading this.props.
    const {
      isSelectable,
      renderTableHeader,
      renderTableContents,
      renderItemMenu,
      store,
      hasDetailsView,
      onDetails,
      copyClassNameFromHeadCells,
      customizeTableRowProps = () => ({}),
      detailsItem,
      tableId,
      isConfigurable,
      isTableColumnHidden,
    } = this.observableProps;
    const { isSelected } = store;

    // Inline column-visibility check from the captured snapshot; this.showColumn
    // reads this.props, which is forbidden here (foreign derivation).
    const isColumnShown = ({ id: columnId, showWithColumn }: TableCellProps) =>
      !isConfigurable || !tableId || !isTableColumnHidden(tableId, columnId, showWithColumn);
    const { positions } = this.columnOrders(renderTableHeader);

    // The key matters for a non-virtual list, where <Table> renders these rows
    // as a list; the virtual one wraps each in a keyed <div> (getRow).
    return (
      <TableRow
        key={item.getId()}
        nowrap
        searchItem={item}
        sortItem={item}
        selected={detailsItem && detailsItem.getId() === item.getId()}
        onClick={hasDetailsView ? prevDefault(() => onDetails?.(item)) : undefined}
        {...customizeTableRowProps(item)}
      >
        {isSelectable && (
          <TableCell checkbox isChecked={isSelected(item)} onClick={prevDefault(() => store.toggleSelection(item))} />
        )}
        {renderTableContents(item).map((content, index) => {
          const cellProps: TableCellProps = isReactNode(content) ? { children: content } : content;
          const headCell = renderTableHeader?.[index];

          if (copyClassNameFromHeadCells && headCell) {
            cellProps.className = cssNames(cellProps.className, headCell.className);
          }

          if (!headCell || isColumnShown(headCell)) {
            return (
              <TableCell
                key={index}
                data-column-id={headCell?.id}
                {...cellProps}
                style={{
                  ...cellProps.style,
                  order: positions.get(columnKeyOf(headCell, index)) ?? cellProps.style?.order,
                  flex: this.columnFlex(headCell?.id, cellProps.style?.flex),
                }}
              />
            );
          }

          return null;
        })}
        {renderItemMenu && (
          <TableCell className="menu" style={{ order: lastColumnOrder }}>
            <div onClick={stopPropagation}>{renderItemMenu(item, store)}</div>
          </TableCell>
        )}
      </TableRow>
    );
  }

  getRow(uid: string) {
    return (
      <div key={uid}>
        <Observer>
          {() => {
            // observableProps, not this.props: this <Observer> is its own derivation.
            const item = this.observableProps.getItems().find((item) => item.getId() === uid);

            if (!item) return null;

            return this.getTableRow(item);
          }}
        </Observer>
      </div>
    );
  }

  removeItemsDialog(selectedItems: Item[]) {
    const { customizeRemoveDialog, store, openConfirmDialog } = this.props;
    const visibleMaxNamesCount = 5;
    const selectedNames = selectedItems
      .map((ns) => ns.getName())
      .slice(0, visibleMaxNamesCount)
      .join(", ");
    const dialogCustomProps = customizeRemoveDialog ? customizeRemoveDialog(selectedItems) : {};
    const selectedCount = selectedItems.length;
    const tailCount = selectedCount > visibleMaxNamesCount ? selectedCount - visibleMaxNamesCount : 0;
    const tail =
      tailCount > 0 ? (
        <>
          {", and "}
          <b>{tailCount}</b>
          {" more"}
        </>
      ) : null;
    const message =
      selectedCount <= 1 ? (
        <p>
          {"Remove item "}
          <b>{selectedNames}</b>?
        </p>
      ) : (
        <p>
          {"Remove "}
          <b>{selectedCount}</b>
          {" items "}
          <b>{selectedNames}</b>
          {tail}?
        </p>
      );
    const { removeSelectedItems, removeItems } = store;
    const onConfirm =
      typeof removeItems === "function"
        ? () => removeItems.apply(store, [selectedItems])
        : typeof removeSelectedItems === "function"
          ? removeSelectedItems.bind(store)
          : noop;

    openConfirmDialog({
      ok: onConfirm,
      labelOk: "Remove",
      message,
      ...dialogCustomProps,
    });
  }

  renderNoItems() {
    if (this.failedToLoad) {
      return <NoItems>{this.props.failedToLoadMessage}</NoItems>;
    }

    if (!this.props.getIsReady()) {
      return <Spinner center data-testid={this.props.spinnerTestId} />;
    }

    if (this.props.getFilters().length > 0) {
      return (
        <NoItems>
          No items found.
          <p>
            <a onClick={() => this.props.pageFiltersStore.reset()} className="contrast">
              Reset filters?
            </a>
          </p>
        </NoItems>
      );
    }

    return <NoItems />;
  }

  renderItems() {
    if (this.props.virtual) {
      return null;
    }

    return this.props.getItems().map((item) => this.getRow(item.getId()));
  }

  renderTableHeader() {
    const { customizeTableRowProps, renderTableHeader, isSelectable, isConfigurable, store, tableId } = this.props;

    if (!renderTableHeader) {
      return null;
    }

    const enabledItems = this.props.getItems().filter((item) => !customizeTableRowProps?.(item).disabled);
    const { positions } = this.columnOrders(renderTableHeader);

    return (
      <TableHead showTopLine nowrap>
        {isSelectable && (
          <Observer>
            {() => (
              <TableCell
                checkbox
                isChecked={store.isSelectedAll(enabledItems)}
                onClick={prevDefault(() => store.toggleSelectionAll(enabledItems))}
              />
            )}
          </Observer>
        )}
        {renderTableHeader.map((cellProps, index) => {
          if (!cellProps || !this.showColumn(cellProps)) return null;

          const dragProps = cellProps.id ? this.columnDragProps(cellProps.id) : undefined;
          const resizable = isResizableColumnId(cellProps.id);

          return (
            <TableCell
              key={cellProps.id ?? index}
              onResizeStart={resizable ? (event) => this.handleResizeStart(cellProps.id!, event) : undefined}
              onResizeReset={resizable ? () => this.autoFitColumn(cellProps.id!) : undefined}
              {...dragProps}
              {...cellProps}
              className={cssNames(cellProps.className, dragProps?.className)}
              resizable={resizable}
              style={{
                ...cellProps.style,
                order: positions.get(columnKeyOf(cellProps, index)) ?? cellProps.style?.order,
                flex: this.columnFlex(cellProps.id, cellProps.style?.flex),
              }}
            />
          );
        })}
        <TableCell className="menu" style={{ order: lastColumnOrder }}>
          {isConfigurable && tableId ? this.renderColumnVisibilityMenu(tableId) : undefined}
        </TableCell>
      </TableHead>
    );
  }

  render() {
    const {
      store,
      hasDetailsView,
      addRemoveButtons = {},
      virtual,
      sortingCallbacks,
      detailsItem,
      className,
      tableProps = {},
      tableId,
      getItems,
      activeTheme,
    } = this.props;
    const selectedItemId = detailsItem && detailsItem.getId();
    const classNames = cssNames(className, "grow", "shrink-0", "basis-0", activeTheme.get().type, {
      resizedColumns: this.columnWidths.size > 0,
    });
    const items = getItems();
    const selectedItems = store.pickOnlySelected(items);

    return (
      <div className="items grow shrink-0 basis-0 flex flex-col" ref={this.tableRef}>
        <Table
          tableId={tableId}
          virtual={virtual}
          selectable={hasDetailsView}
          sortable={sortingCallbacks}
          getTableRow={this.getRow}
          renderRow={virtual ? undefined : this.renderRow}
          items={items}
          selectedItemId={selectedItemId}
          noItems={this.renderNoItems()}
          className={classNames}
          {...tableProps}
        >
          {this.renderTableHeader()}
          {this.renderItems()}
        </Table>

        <Observer>
          {() => (
            <AddRemoveButtons
              onRemove={
                (store.removeItems || store.removeSelectedItems) && selectedItems.length > 0
                  ? () => this.removeItemsDialog(selectedItems)
                  : undefined
              }
              removeTooltip={`Remove selected items (${selectedItems.length})`}
              {...addRemoveButtons}
            />
          )}
        </Observer>
      </div>
    );
  }

  showColumn({ id: columnId, showWithColumn }: TableCellProps): boolean {
    const { tableId, isConfigurable } = this.props;

    return !isConfigurable || !tableId || !this.props.isTableColumnHidden(tableId, columnId, showWithColumn);
  }

  renderResetColumnOrder() {
    const { defaults, order } = this.columnOrders(this.props.renderTableHeader);

    if (!isCustomColumnOrder(order, defaults)) return null;

    return (
      <MenuItem key="reset-column-order" onClick={() => this.saveColumnOrder(undefined)}>
        Reset column order
      </MenuItem>
    );
  }

  renderColumnVisibilityMenu(tableId: string) {
    const { renderTableHeader = [] } = this.props;

    return (
      <MenuActions
        id="menu-actions-for-item-object-list-content"
        className="ItemListLayoutVisibilityMenu"
        toolbar={false}
        autoCloseOnSelect={false}
      >
        {renderTableHeader
          .filter(isDefined)
          .filter((props): props is TableCellProps & { id: string } => !!props.id)
          .filter((props) => !props.showWithColumn)
          .map((cellProps) => (
            <MenuItem key={cellProps.id} className="input">
              <Checkbox
                label={cellProps.title ?? `<${cellProps.className}>`}
                value={this.showColumn(cellProps)}
                onChange={() => this.props.toggleTableColumnVisibility(tableId, cellProps.id)}
              />
            </MenuItem>
          ))}
        {this.renderResetColumnOrder()}
        {this.columnWidths.size > 0 && (
          <MenuItem key="reset-column-widths" onClick={() => this.resetColumnWidths()}>
            Reset column widths
          </MenuItem>
        )}
      </MenuActions>
    );
  }
}

export const ItemListLayoutContent = withInjectables<Dependencies, ItemListLayoutContentProps<ItemObject, boolean>>(
  NonInjectedItemListLayoutContent,
  {
    getProps: (di, props) => ({
      ...props,
      activeTheme: di.inject(activeThemeInjectable),
      pageFiltersStore: di.inject(pageFiltersStoreInjectable),
      openConfirmDialog: di.inject(openConfirmDialogInjectable),
      toggleTableColumnVisibility: di.inject(toggleTableColumnVisibilityInjectable),
      isTableColumnHidden: di.inject(isTableColumnHiddenInjectable),
      columnResizeStorage: di.inject(columnResizeStorageInjectable),
      columnOrderStorage: di.inject(columnOrderStorageInjectable),
    }),
  },
) as <Item extends ItemObject, PreLoadStores extends boolean>(
  props: ItemListLayoutContentProps<Item, PreLoadStores>,
) => React.ReactElement;
