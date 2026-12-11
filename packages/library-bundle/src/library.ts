import { createInMemoryLibrary } from "./in-memory-library";
import type { InMemoryLibrary } from "./in-memory-library";
import { loadInTime } from "./load-in-time";
import { LibraryBundle } from "./schema";

/** What asking for the instance's Library answers. */
export type LibraryAnswer =
  | { library: InMemoryLibrary; status: "ready" }
  /** The load failed or timed out (reported); the next ask tries again. */
  | { status: "unavailable" };

export interface Library {
  /** The instance's Library, loading it on the first ask (and after a failed one). */
  get: () => Promise<LibraryAnswer>;
}

/** How long a load may take before it counts as failed, so a slow Blob never holds a request. */
export const LIBRARY_LOAD_TIMEOUT_MS = 10_000;

/** Validates a parsed bundle, throwing every problem with its path. */
const readBundle = (json: unknown) => {
  const parsed = LibraryBundle.safeParse(json);

  if (!parsed.success) {
    throw new Error(
      `Invalid Library bundle: ${parsed.error.issues
        .map((issue) =>
          issue.path.length > 0
            ? `${issue.path.join(".")}: ${issue.message}`
            : issue.message
        )
        .join("; ")}`
    );
  }

  return parsed.data;
};

/**
 * The instance's new Library (ADR 0022): `load` (see `libraryBundleSource`)
 * runs on the first `get`, its answer is validated against the bundle schema and
 * built into the in-memory Library once, then kept for the life of the
 * instance and never reloaded: a new bundle reaches an app by its redeploy.
 *
 * - Concurrent first asks share one load.
 * - A load that fails, times out (`loadTimeoutMs`) or answers an invalid
 *   bundle is reported through `reportError` and answers `unavailable`; the
 *   next `get` loads again.
 * - Media URLs are on the Supabase project at `supabaseUrl`.
 */
export const createLibrary = ({
  load,
  loadTimeoutMs = LIBRARY_LOAD_TIMEOUT_MS,
  reportError,
  supabaseUrl,
}: {
  load: () => Promise<unknown>;
  loadTimeoutMs?: number;
  reportError: (error: Error) => Promise<void> | void;
  supabaseUrl: string;
}): Library => {
  let library: InMemoryLibrary | null = null;
  let loading: Promise<void> | null = null;

  const loadOnce = async () => {
    try {
      const json = await loadInTime(load, {
        timeoutMs: loadTimeoutMs,
        what: "Library bundle",
      });

      library = createInMemoryLibrary(readBundle(json), { supabaseUrl });
    } catch (error) {
      await reportError(
        error instanceof Error
          ? error
          : new Error("Library bundle load failed", { cause: error })
      );
    }
  };

  return {
    get: async () => {
      if (!library) {
        loading ??= loadOnce().finally(() => {
          loading = null;
        });

        await loading;
      }

      return library ? { library, status: "ready" } : { status: "unavailable" };
    },
  };
};
