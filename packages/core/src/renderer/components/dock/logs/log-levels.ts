/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

export type LogLevel = "error" | "warning";

/** Which lines a logs tab shows: all, warnings and errors, or errors only. */
export type LogLevelFilter = "all" | "warning" | "error";

const errorPatterns = [
  // Plain-text levels, written in capitals by most loggers.
  /\b(ERROR|ERR|FATAL|PANIC|CRITICAL|CRIT|SEVERE|EMERG|ALERT)\b/,
  // JSON and logfmt levels.
  /"(level|lvl|severity)"\s*:\s*"(error|err|fatal|panic|critical|crit|severe|emergency|alert)"/i,
  /\b(level|lvl|severity)=(error|err|fatal|panic|critical|crit)\b/i,
  // klog: E0115 10:00:00.000000
  /(^|\s)[EF]\d{4} \d{2}:\d{2}:\d{2}/,
  // Exceptions: java.lang.IllegalStateException: …, ValueError: …, Traceback
  /\b[A-Za-z_.]*(Exception|Error):\s/,
  /^Traceback \(most recent call last\)/,
];

const warningPatterns = [
  /\b(WARN|WARNING)\b/,
  /"(level|lvl|severity)"\s*:\s*"(warn|warning)"/i,
  /\b(level|lvl|severity)=(warn|warning)\b/i,
  /(^|\s)W\d{4} \d{2}:\d{2}:\d{2}/,
];

// ANSI colour codes would hide a level from the patterns.
const ansi = /\u001b\[[0-9;]*m/g;

/** The level of a log line, when it states one: error, warning or none. */
export const logLevelOf = (line: string): LogLevel | undefined => {
  const plain = line.includes("\u001b") ? line.replace(ansi, "") : line;

  if (errorPatterns.some((pattern) => pattern.test(plain))) return "error";
  if (warningPatterns.some((pattern) => pattern.test(plain))) return "warning";

  return undefined;
};

export const matchesLogLevel = (line: string, filter: LogLevelFilter | undefined) => {
  if (!filter || filter === "all") return true;

  const level = logLevelOf(line);

  return filter === "error" ? level === "error" : level !== undefined;
};
