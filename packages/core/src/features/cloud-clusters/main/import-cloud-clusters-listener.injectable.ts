/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { chmod, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import * as yaml from "js-yaml";
import getCustomKubeConfigFilePathInjectable from "../../../common/app-paths/get-custom-kube-config-directory/get-custom-kube-config-directory.injectable";
import { findExecutable } from "../../ai-tools/main/find-executable";
import { importCloudClustersChannel } from "../common/cloud-clusters";
import { importCloudClusters } from "./import";
import { runCli } from "./run-cli";

const importCloudClustersListenerInjectable = getRequestChannelListenerInjectable({
  id: "import-cloud-clusters-listener",
  channel: importCloudClustersChannel,
  getHandler: (di) => {
    const filePathOf = di.inject(getCustomKubeConfigFilePathInjectable);

    return (clusters) =>
      importCloudClusters(clusters, {
        findExecutable: (command) => findExecutable(command),
        run: runCli,
        parseYaml: (text) => yaml.load(text),
        filePathOf,
        writeFile: async (filePath, content) => {
          await mkdir(path.dirname(filePath), { recursive: true });
          await writeFile(filePath, content, { encoding: "utf-8", mode: 0o600 });
          await chmod(filePath, 0o600);
        },
      });
  },
});

export default importCloudClustersListenerInjectable;
