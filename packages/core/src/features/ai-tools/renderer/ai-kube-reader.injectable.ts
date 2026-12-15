/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import apiKubeGetInjectable from "../../../renderer/k8s/api-kube-get.injectable";
import { classifyKubeRequest } from "../common/kube-request-policy";

export type AiKubeQuery = Record<string, string | number | undefined>;

/**
 * Reads the Kubernetes API for Ask AI context. GET only, never Secrets and
 * never an interactive subresource: the same policy that gates the AI
 * assistants' own requests, applied before ProLens collects anything.
 * Answers are cached for a short time so the sources of one question, and a
 * preview followed by the question, share them.
 */
export interface AiKubeReader {
  /** The object or list at `path`, or undefined when it does not exist or cannot be read. */
  get: <T = Record<string, any>>(path: string, query?: AiKubeQuery) => Promise<T | undefined>;
  list: <T = Record<string, any>>(path: string, query?: AiKubeQuery) => Promise<T[]>;
}

const cacheLifetimeMs = 30_000;
const maxCacheEntries = 300;

export const isAllowedAiRead = (path: string) => classifyKubeRequest("GET", path).kind === "read";

const aiKubeReaderInjectable = getInjectable({
  id: "ai-kube-reader",
  instantiate: (di): AiKubeReader => {
    const apiKubeGet = di.inject(apiKubeGetInjectable);
    const cache = new Map<string, { at: number; value: Promise<unknown> }>();

    const get = async <T>(path: string, query: AiKubeQuery = {}): Promise<T | undefined> => {
      if (!isAllowedAiRead(path)) {
        throw new Error(`ProLens does not read ${path} for AI context`);
      }

      const definedQuery = Object.fromEntries(
        Object.entries(query)
          .filter(([, value]) => value !== undefined && value !== "")
          .map(([key, value]) => [key, String(value)]),
      );
      const key = `${path}?${new URLSearchParams(definedQuery).toString()}`;
      const now = Date.now();
      const cached = cache.get(key);

      if (cached && now - cached.at < cacheLifetimeMs) {
        return cached.value as Promise<T | undefined>;
      }

      if (cache.size >= maxCacheEntries) {
        cache.delete(cache.keys().next().value as string);
      }

      const value = (async () => {
        try {
          return (await apiKubeGet(path, { query: definedQuery })) as T;
        } catch {
          cache.delete(key);

          return undefined;
        }
      })();

      cache.set(key, { at: now, value });

      return value;
    };

    return {
      get,
      list: async <T>(path: string, query?: AiKubeQuery) =>
        ((await get<{ items?: T[] }>(path, query))?.items ?? []) as T[],
    };
  },
});

export default aiKubeReaderInjectable;
