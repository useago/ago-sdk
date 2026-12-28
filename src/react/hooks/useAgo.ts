import { useEffect, useMemo, useState } from "react";
import { AgoClient } from "../../client/AgoClient";
import type { AgoConfig } from "../../client/types";

export type UseAgoOptions = AgoConfig;

export interface UseAgoResult {
  /** The AGO client instance */
  client: AgoClient;
  /** Whether the client is ready */
  isReady: boolean;
}

/**
 * Hook to create and manage an AgoClient instance
 *
 * Pass `null` to skip client creation entirely (used by `AgoProvider` when an
 * external client is supplied — constructing a throwaway client would waste
 * resources and fail `baseUrl` validation).
 */
export function useAgo(config: UseAgoOptions): UseAgoResult;
export function useAgo(
  config: UseAgoOptions | null
): { client: AgoClient | null; isReady: boolean };
export function useAgo(
  config: UseAgoOptions | null
): { client: AgoClient | null; isReady: boolean } {
  const [isReady, setIsReady] = useState(false);
  // StrictMode can discard a render. Only the committed client may install
  // listeners, watch errors or start remote assistance.
  const client = useMemo(
    () => config && new AgoClient(config, "deferred"),
    // Only baseUrl/widgetId recreate the client. Other props update it below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [config?.baseUrl, config?.widgetId]
  );

  useEffect(() => {
    client?.reviveAfterDestroy();
    setIsReady(true);
    return () => client?.destroy();
  }, [client]);

  // Update config when it changes (except for the keys that recreate the client)
  useEffect(() => {
    if (client && config) {
      client.updateConfig({
        agent: config.agent,
        defaultAgentId: config.defaultAgentId,
        permission: config.permission,
        language: config.language ?? null,
        userEmail: config.userEmail,
        userJwt: config.userJwt,
        metadata: config.metadata ?? null,
        debug: config.debug,
        warnOnEmptyReply: config.warnOnEmptyReply,
        fetch: config.fetch,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    client,
    config?.agent,
    config?.defaultAgentId,
    config?.permission,
    config?.language,
    config?.userEmail,
    config?.userJwt,
    config?.metadata,
    config?.debug,
    config?.warnOnEmptyReply,
    config?.fetch,
  ]);

  return {
    client,
    isReady,
  };
}
