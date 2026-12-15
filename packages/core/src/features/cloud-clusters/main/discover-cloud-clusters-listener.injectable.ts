/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { findExecutable } from "../../ai-tools/main/find-executable";
import { discoverCloudClustersChannel } from "../common/cloud-clusters";
import { discoverCloudClusters } from "./discover";
import { runCli } from "./run-cli";

const discoverCloudClustersListenerInjectable = getRequestChannelListenerInjectable({
  id: "discover-cloud-clusters-listener",
  channel: discoverCloudClustersChannel,
  getHandler: () => (request) =>
    discoverCloudClusters(request, { findExecutable: (command) => findExecutable(command), run: runCli }),
});

export default discoverCloudClustersListenerInjectable;
