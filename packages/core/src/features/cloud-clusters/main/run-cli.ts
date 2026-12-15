/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { execFile } from "node:child_process";

import type { RunCli } from "./discover";

/**
 * Runs a cloud CLI directly, without a shell, with the application's
 * (shell-synced) environment, so the user's profiles and sign-ins apply.
 */
export const runCli: RunCli = (command, args) =>
  new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      {
        timeout: 60_000,
        maxBuffer: 32 * 1024 * 1024,
        env: { ...process.env, AWS_PAGER: "", CLOUDSDK_CORE_DISABLE_PROMPTS: "1" },
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(String(stderr || error.message).trim()));
        } else {
          resolve(String(stdout));
        }
      },
    );
  });
