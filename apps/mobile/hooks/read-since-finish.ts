import { hashKey, useQueryClient } from "@tanstack/react-query";
import type { QueryKey } from "@tanstack/react-query";
import { useCallback, useSyncExternalStore } from "react";

/**
 * A read's data once it has landed since the last invalidation of its
 * query, else `undefined`: while it's unread, invalidated and not yet read
 * again, or failed (a failed read counts as invalidated). The app's own
 * Finish invalidates every read it changes (`readsChangedByFinish`) before
 * it opens the Summary, so on the celebration this is the read as it stands
 * after the finish, never a cached answer from before it. A periodic refetch
 * of a read that already landed keeps showing it. It reads the cache only:
 * the caller's own query observer fetches.
 */
export const useReadSinceFinish = <TData>(
  queryKey: QueryKey
): TData | undefined => {
  const cache = useQueryClient().getQueryCache();
  // The app's queries keep react-query's default key hash.
  const queryHash = hashKey(queryKey);

  const subscribe = useCallback(
    (onChange: () => void) => cache.subscribe(onChange),
    [cache]
  );

  // The query's state object is replaced on every change, so it's a stable
  // snapshot between changes.
  const getState = useCallback(
    () => cache.get<TData, Error, TData>(queryHash)?.state,
    [cache, queryHash]
  );

  const state = useSyncExternalStore(subscribe, getState, getState);

  return state?.status === "success" && !state.isInvalidated
    ? state.data
    : undefined;
};
