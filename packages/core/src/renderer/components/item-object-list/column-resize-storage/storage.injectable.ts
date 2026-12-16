/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import createStorageInjectable from "../../../utils/create-storage/create-storage.injectable";

/** Pixel widths of resized columns, by table id and then column id. */
export interface ColumnResizeStorageState {
  [tableId: string]: {
    [columnId: string]: number;
  };
}

const columnResizeStorageInjectable = getInjectable({
  id: "column-resize-storage",

  instantiate: (di) => {
    const createStorage = di.inject(createStorageInjectable);

    // "column-resizes", the earlier key, held relative flex-grow factors, not pixels.
    return createStorage<ColumnResizeStorageState>("column-widths", {});
  },
});

export default columnResizeStorageInjectable;
