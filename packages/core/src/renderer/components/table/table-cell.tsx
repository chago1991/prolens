/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./table-cell.scss";

import { Icon } from "@freelensapp/icon";
import { cssNames } from "@freelensapp/utilities";
import autoBindReact from "auto-bind/react";
import React from "react";
import { Checkbox } from "../checkbox";

import type { TableCellProps } from "@freelensapp/list-layout";

export type TableCellElem = React.ReactElement<TableCellProps>;

export class TableCell extends React.Component<TableCellProps> {
  private suppressClick = false;

  constructor(props: TableCellProps) {
    super(props);
    autoBindReact(this);
  }

  onClick(evt: React.MouseEvent<HTMLDivElement>) {
    const { _sort, sortBy, onClick } = this.props;

    if (this.suppressClick) {
      return;
    }

    onClick?.(evt);

    if (_sort && typeof sortBy === "string") {
      _sort(sortBy);
    }
  }

  private suppressClickUntilMouseUp() {
    this.suppressClick = true;

    const clear = () => {
      window.removeEventListener("mouseup", clear);
      // Defer clearing so the subsequent click event (fired after mouseup) is suppressed.
      requestAnimationFrame(() => {
        this.suppressClick = false;
      });
    };

    window.addEventListener("mouseup", clear);
  }

  /** Shows the full text of a cell as its tooltip while it is cut off. */
  onMouseEnter(evt: React.MouseEvent<HTMLDivElement>) {
    this.props.onMouseEnter?.(evt);

    const cell = evt.currentTarget;

    if (this.props.checkbox || (cell.title && !cell.dataset.overflowTitle)) return;

    const overflowing = [cell, ...Array.from(cell.children)].some((elem) => elem.scrollWidth > elem.clientWidth + 1);
    const text = overflowing ? cell.textContent?.trim() : undefined;

    if (text) {
      cell.title = text;
      cell.dataset.overflowTitle = "true";
    } else if (cell.dataset.overflowTitle) {
      cell.removeAttribute("title");
      delete cell.dataset.overflowTitle;
    }
  }

  renderSortIcon() {
    const { sortBy, _sorting } = this.props;

    if (!_sorting || !sortBy) {
      return null;
    }

    const sortActive = _sorting.sortBy === sortBy;
    const sortIconName = !sortActive || _sorting.orderBy === "desc" ? "arrow_drop_down" : "arrow_drop_up";

    return <Icon className={cssNames("sortIcon", { enabled: sortActive })} material={sortIconName} />;
  }

  renderCheckbox() {
    const { checkbox, isChecked } = this.props;
    const showCheckbox = isChecked !== undefined;

    if (checkbox && showCheckbox) {
      return <Checkbox value={isChecked} />;
    }

    return null;
  }

  render() {
    const {
      className,
      checkbox,
      isChecked,
      scrollable,
      sortBy,
      _sort,
      _sorting,
      _nowrap,
      children,
      title,
      showWithColumn,
      resizable,
      onResizeStart,
      onResizeReset,
      style,
      ...cellProps
    } = this.props;

    const classNames = cssNames("TableCell", className, {
      checkbox,
      scrollable,
      nowrap: _nowrap,
      sorting: _sort && typeof sortBy === "string",
    });
    const content = title || children;
    // A bare text cell gets an element of its own, so a narrow column can end it with an ellipsis.
    const isText = typeof content === "string" || typeof content === "number";

    return (
      <div {...cellProps} className={classNames} style={style} onClick={this.onClick} onMouseEnter={this.onMouseEnter}>
        {this.renderCheckbox()}
        {_nowrap ? (
          <div className="content">{content}</div>
        ) : isText ? (
          <span className="text">{content}</span>
        ) : (
          content
        )}
        {this.renderSortIcon()}
        {resizable ? (
          <div
            className="resize-handle"
            onMouseDown={(event) => {
              if (event.button !== 0) return;
              // No text selection and no column drag start from the separator.
              event.preventDefault();
              event.stopPropagation();
              this.suppressClickUntilMouseUp();
              onResizeStart?.(event.nativeEvent);
            }}
            onClick={(event) => event.stopPropagation()}
            onDoubleClick={(event) => {
              event.stopPropagation();
              onResizeReset?.();
            }}
          />
        ) : null}
      </div>
    );
  }
}
