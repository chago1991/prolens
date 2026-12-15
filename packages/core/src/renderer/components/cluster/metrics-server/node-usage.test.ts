/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { summarizeNodeUsage } from "./node-usage";

describe("summarizeNodeUsage", () => {
  it("sums usage against allocatable and orders nodes by load", () => {
    const usage = summarizeNodeUsage(
      [
        { metadata: { name: "a" }, status: { allocatable: { cpu: "4", memory: "8Gi" } } },
        { metadata: { name: "b" }, status: { allocatable: { cpu: "2", memory: "4Gi" } } },
        { metadata: { name: "c" }, status: { allocatable: { cpu: "2", memory: "4Gi" } } },
      ],
      [
        { metadata: { name: "a" }, usage: { cpu: "500m", memory: "1Gi" } },
        { metadata: { name: "b" }, usage: { cpu: "1800m", memory: "1Gi" } },
      ],
    );

    expect(usage.cpuUsed).toBeCloseTo(2.3);
    expect(usage.cpuAllocatable).toBe(6);
    expect(usage.memoryUsed).toBe(2 * 1024 ** 3);
    expect(usage.nodes.map((node) => node.name)).toEqual(["b", "a"]);
    expect(usage.missing).toEqual(["c"]);
  });
});
