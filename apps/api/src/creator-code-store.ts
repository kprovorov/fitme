import { z } from "zod";

/**
 * A User's Creator code as their Clerk User's public metadata keeps it, under
 * `creatorCode` (ADR 0032): the code, in capitals, and its Creator's name.
 * The app reads it from Clerk; only this API writes it.
 */
export interface StoredCreatorCode {
  code: string;
  name: string;
}

/**
 * Where a User's Creator code is kept: their Clerk User's public metadata.
 * `read` answers `null` without one (or with one that isn't this shape);
 * `write` sets it and leaves every other metadata key alone. Both reject with
 * `CreatorCodeStoreUnavailableError` when Clerk can't be asked.
 */
export interface CreatorCodeStore {
  read: (userId: string) => Promise<StoredCreatorCode | null>;
  write: (userId: string, creatorCode: StoredCreatorCode) => Promise<void>;
}

/** Clerk couldn't be asked: it failed, took too long, or there's no key. */
export class CreatorCodeStoreUnavailableError extends Error {
  override name = "CreatorCodeStoreUnavailableError";
}

/** The public metadata key the Creator code is kept under. */
export const CREATOR_CODE_METADATA_KEY = "creatorCode";

/** How long a Clerk request may take before it counts as failed. */
export const CLERK_TIMEOUT_MS = 5000;

const CLERK_API_URL = "https://api.clerk.com/v1";

/** The `fetch` the store asks Clerk through; the global one unless a test stubs it. */
export type ClerkFetch = (url: string, init: RequestInit) => Promise<Response>;

const StoredCreatorCodeSchema = z.object({
  code: z.string().min(1),
  name: z.string(),
});

const ClerkUser = z.object({
  public_metadata: z
    .record(z.string(), z.unknown())
    .nullish()
    .transform((metadata) => metadata ?? {}),
});

/** Fails as unavailable on anything but a 2xx, its body unread. */
const failIfNotOk = async (response: Response) => {
  if (!response.ok) {
    // Unread, it would keep the connection out of the pool.
    await response.body?.cancel();

    throw new CreatorCodeStoreUnavailableError(
      `Clerk answered ${response.status}`
    );
  }
};

/**
 * The Creator codes kept in Clerk's Backend API with the instance's secret
 * key: Get User (`GET /users/{id}`) to read the User's public metadata, and
 * Merge User Metadata (`PATCH /users/{id}/metadata`, a deep merge) to write
 * `creatorCode` alone. The key goes nowhere else: no error this throws
 * carries it, or anything Clerk answered.
 */
export const clerkCreatorCodeStore = ({
  fetch = globalThis.fetch,
  secretKey,
  timeoutMs = CLERK_TIMEOUT_MS,
}: {
  fetch?: ClerkFetch;
  secretKey: string;
  timeoutMs?: number;
}): CreatorCodeStore => {
  const ask = async (path: string, init: RequestInit = {}) => {
    try {
      return await fetch(`${CLERK_API_URL}${path}`, {
        ...init,
        headers: {
          accept: "application/json",
          authorization: `Bearer ${secretKey}`,
          "content-type": "application/json",
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      // Only the failure's kind: fetch's own message can quote a header
      // value, the key included.
      const kind = error instanceof Error ? error.name : "unknown";

      throw new CreatorCodeStoreUnavailableError(
        `Clerk didn't answer (${kind})`
      );
    }
  };

  return {
    read: async (userId) => {
      const response = await ask(`/users/${encodeURIComponent(userId)}`);

      await failIfNotOk(response);

      let body: unknown;

      try {
        body = await response.json();
      } catch {
        throw new CreatorCodeStoreUnavailableError("Clerk's answer isn't JSON");
      }

      const user = ClerkUser.safeParse(body);

      if (!user.success) {
        throw new CreatorCodeStoreUnavailableError(
          "Clerk's answer isn't a User"
        );
      }

      const stored = StoredCreatorCodeSchema.safeParse(
        user.data.public_metadata[CREATOR_CODE_METADATA_KEY]
      );

      // Anything else under the key is no Creator code: WinWinKit's claim
      // then decides, and the write puts the right one there.
      return stored.success ? stored.data : null;
    },
    write: async (userId, { code, name }) => {
      const response = await ask(
        `/users/${encodeURIComponent(userId)}/metadata`,
        {
          body: JSON.stringify({
            public_metadata: { [CREATOR_CODE_METADATA_KEY]: { code, name } },
          }),
          method: "PATCH",
        }
      );

      await failIfNotOk(response);
      await response.body?.cancel();
    },
  };
};

/**
 * The Creator codes kept in Clerk with `CLERK_SECRET_KEY`; without one, every
 * read and write fails as unavailable and asks no one.
 */
export const creatorCodeStoreFromEnv = (
  env: { CLERK_SECRET_KEY?: string | undefined },
  { fetch }: { fetch?: ClerkFetch } = {}
): CreatorCodeStore => {
  const secretKey = env.CLERK_SECRET_KEY;

  if (!secretKey) {
    const missing = () =>
      Promise.reject(
        new CreatorCodeStoreUnavailableError("CLERK_SECRET_KEY is not set")
      );

    return { read: missing, write: missing };
  }

  return clerkCreatorCodeStore({ fetch, secretKey });
};
