/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import {
  allocationRequestPath,
  costServiceCandidates,
  endpointFromService,
  formatMoney,
  parseAllocationResponse,
  summarizeCosts,
} from "./cost-model";

describe("cost model", () => {
  it("builds the service proxy path of an OpenCost service", () => {
    const endpoint = endpointFromService(costServiceCandidates[0], {
      metadata: { name: "opencost", namespace: "opencost" },
      spec: {
        ports: [
          { name: "http", port: 9003 },
          { name: "ui", port: 9090 },
        ],
      },
    })!;

    expect(allocationRequestPath(endpoint)).toBe(
      "/api/v1/namespaces/opencost/services/opencost%3A9003/proxy/allocation/compute",
    );
  });

  it("parses, sums steps and sorts allocations, estimating unused requests", () => {
    const rows = parseAllocationResponse({
      code: 200,
      data: [
        {
          shop: {
            name: "shop",
            cpuCost: 2,
            ramCost: 1,
            totalCost: 3,
            cpuCoreRequestAverage: 2,
            cpuCoreUsageAverage: 0.5,
            totalEfficiency: 0.3,
          },
          __idle__: { name: "__idle__", cpuCost: 1, ramCost: 1, totalCost: 2 },
        },
        {
          shop: {
            name: "shop",
            cpuCost: 2,
            ramCost: 1,
            totalCost: 3,
            cpuCoreRequestAverage: 2,
            cpuCoreUsageAverage: 0.5,
          },
        },
      ],
    });

    expect(rows.map((row) => [row.name, row.totalCost])).toEqual([
      ["shop", 6],
      ["__idle__", 2],
    ]);
    expect(rows[0].idleRequestCost).toBeCloseTo(3);
    expect(rows[1].special).toBe(true);

    const summary = summarizeCosts(rows, 7);

    expect(summary.total).toBe(8);
    expect(summary.monthly).toBeCloseTo((8 / 7) * 30);
    expect(summary.idle).toBe(2);
    expect(summary.idleRequests).toBeCloseTo(3);
  });

  it("reports errors of the cost model", () => {
    expect(() => parseAllocationResponse({ code: 400, message: "bad window" })).toThrow("bad window");
  });

  it("formats money", () => {
    expect(formatMoney(1234.5)).toBe("$1235");
    expect(formatMoney(3.456)).toBe("$3.46");
    expect(formatMoney(0.0123)).toBe("$0.012");
  });
});
