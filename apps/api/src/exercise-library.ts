import { createLibrary } from "@fitme/library-bundle/library";
import type { Library } from "@fitme/library-bundle/library";
import { libraryBundleSource } from "@fitme/library-bundle/source";

export type { Library } from "@fitme/library-bundle/library";

/**
 * The media origin outside Vercel when SUPABASE_URL is unset (local runs,
 * tests): the URLs then point at no real project, as the Library API's do.
 */
export const PLACEHOLDER_SUPABASE_URL = "https://example.supabase.co";

/** How long a failed load keeps the Library unavailable before the next request loads again. */
export const LIBRARY_RETRY_INTERVAL_MS = 60_000;

/**
 * `library`, answering `unavailable` at once for `retryIntervalMs` after a
 * failed load, so an outage costs each request nothing (no 10 s wait, no
 * report) and Blob gets one retry a minute.
 */
export const withRetryInterval = (
  library: Library,
  {
    now = Date.now,
    retryIntervalMs = LIBRARY_RETRY_INTERVAL_MS,
  }: { now?: () => number; retryIntervalMs?: number } = {}
): Library => {
  let failedAt: number | null = null;

  return {
    get: async () => {
      if (failedAt !== null && now() - failedAt < retryIntervalMs) {
        return { status: "unavailable" };
      }

      const answer = await library.get();

      failedAt = answer.status === "unavailable" ? now() : null;

      return answer;
    },
  };
};

/**
 * The instance's new Library (ADR 0022) over the bundle the environment
 * names: production's Blob store (`exercises.json`), LIBRARY_BUNDLE or the
 * committed fixture anywhere else. Loaded on the first request that reads an
 * Exercise and kept; every failed load is reported through `reportError`, and
 * the next one waits `LIBRARY_RETRY_INTERVAL_MS`.
 * Media URLs are on SUPABASE_URL's project (required on Vercel, where an unset
 * one is reported at startup and answers a placeholder project's URLs).
 */
export const exerciseLibraryFromEnv = (
  reportError: (error: Error) => Promise<void>
): Library =>
  withRetryInterval(
    createLibrary({
      load: libraryBundleSource({
        env: {
          BLOB_STORE_ID: process.env.BLOB_STORE_ID,
          LIBRARY_BUNDLE: process.env.LIBRARY_BUNDLE,
          VERCEL_ENV: process.env.VERCEL_ENV,
        },
      }).load,
      reportError,
      supabaseUrl: process.env.SUPABASE_URL || PLACEHOLDER_SUPABASE_URL,
    })
  );

/** The `library_unavailable` answer of a read whose bundle couldn't be loaded (its load reported why). */
export const libraryUnavailable = {
  error: {
    code: "library_unavailable",
    message: "The Library is unavailable; try again",
  },
} as const;
