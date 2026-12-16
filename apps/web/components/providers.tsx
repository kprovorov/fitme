"use client";

import {
  environmentManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import type { ReactNode } from "react";

import { SentryUser } from "~/components/sentry-user";

const STALE_TIME_MS = 60_000;

const makeQueryClient = () =>
  new QueryClient({
    defaultOptions: { queries: { staleTime: STALE_TIME_MS } },
  });

let browserQueryClient: QueryClient | undefined;

/**
 * A new client for every server render, so no request sees another's cache,
 * and one for the browser's whole visit, so a render React throws away doesn't
 * take the cache with it.
 */
const getQueryClient = () => {
  if (environmentManager.isServer()) {
    return makeQueryClient();
  }

  browserQueryClient ??= makeQueryClient();

  return browserQueryClient;
};

export const Providers = ({ children }: { children: ReactNode }) => {
  const queryClient = getQueryClient();

  return (
    <QueryClientProvider client={queryClient}>
      <SentryUser />
      {children}
      <ReactQueryDevtools initialIsOpen={false} />
    </QueryClientProvider>
  );
};
