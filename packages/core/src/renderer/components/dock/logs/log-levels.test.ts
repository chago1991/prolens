/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { logLevelOf, matchesLogLevel } from "./log-levels";

describe("logLevelOf", () => {
  it.each([
    ["2026-12-15 ERROR failed to connect", "error"],
    ['{"level":"error","msg":"boom"}', "error"],
    ["ts=1 level=fatal msg=bye", "error"],
    ["E1215 10:00:00.123456 1 controller.go:12] sync failed", "error"],
    ["java.lang.IllegalStateException: not ready", "error"],
    ["\u001b[31mFATAL\u001b[0m out of memory", "error"],
    ["WARN slow query", "warning"],
    ['{"severity":"WARNING","message":"retrying"}', "warning"],
    ["W1215 10:00:00.000000 1 reflector.go:1] watch closed", "warning"],
    ["INFO started", undefined],
    ["handled 0 errors", undefined],
  ])("%s → %s", (line, level) => {
    expect(logLevelOf(line)).toBe(level);
  });
});

describe("matchesLogLevel", () => {
  it("keeps everything, warnings and errors, or errors only", () => {
    expect(matchesLogLevel("INFO ok", "all")).toBe(true);
    expect(matchesLogLevel("INFO ok", "warning")).toBe(false);
    expect(matchesLogLevel("WARN hm", "warning")).toBe(true);
    expect(matchesLogLevel("WARN hm", "error")).toBe(false);
    expect(matchesLogLevel("ERROR no", "error")).toBe(true);
  });
});
