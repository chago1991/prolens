/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { Hotbar } from "../../hotbar/storage/common/hotbar";
import { pinToCloudHotbar } from "./pin-to-cloud-hotbar";

const logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {}, silly: () => {} } as any;

describe("pinToCloudHotbar", () => {
  it("creates the Cloud hotbar once and fills its empty cells without duplicates", () => {
    const hotbars: Hotbar[] = [];
    const deps = {
      findHotbarByName: (name: string) => hotbars.find((hotbar) => hotbar.name.get() === name),
      addHotbar: (data: { name: string }) => void hotbars.push(new Hotbar({ logger }, data)),
    };
    const clusters = [
      { contextName: "eks:a", clusterId: "1" },
      { contextName: "eks:b", clusterId: "2" },
    ];

    expect(pinToCloudHotbar(clusters, deps)).toBe(0);
    expect(pinToCloudHotbar(clusters, deps)).toBe(0);
    expect(hotbars).toHaveLength(1);
    expect(hotbars[0].items.filter(Boolean).map((item) => item?.entity.uid)).toEqual(["1", "2"]);
  });

  it("reports clusters that do not fit", () => {
    const hotbar = new Hotbar({ logger }, { name: "Cloud", items: [null] });
    const overflow = pinToCloudHotbar(
      [
        { contextName: "a", clusterId: "1" },
        { contextName: "b", clusterId: "2" },
      ],
      { findHotbarByName: () => hotbar, addHotbar: () => {} },
    );

    expect(overflow).toBe(1);
  });
});
