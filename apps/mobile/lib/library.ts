import { createLibrary, LibraryUnavailableError } from "@fitme/library-sdk";
import type { Library } from "@fitme/library-sdk";

import { resolveBackendUrl } from "~/lib/backend-url";
import { getClerk } from "~/lib/clerk";

const notConfigured = () =>
  new LibraryUnavailableError({
    cause: new Error("EXPO_PUBLIC_LIBRARY_URL is not set"),
  });

/** Answers every call unavailable, with no request: no URL to send it to. */
const unconfigured: Library = {
  covers: () => Promise.reject(notConfigured()),
};

let library: Library | undefined;

/**
 * The Library API, called as the signed-in User with their Clerk session
 * token, resolved per request so Clerk's refreshes apply. Created on first
 * use, and read for the Covers only (Exercises come from the Public API).
 * Unset `EXPO_PUBLIC_LIBRARY_URL` fails every call unavailable, so no Cover
 * shows.
 */
export const getLibrary = (): Library => {
  if (!library) {
    const url = resolveBackendUrl(process.env.EXPO_PUBLIC_LIBRARY_URL);
    library = url
      ? createLibrary({
          token: async () => (await getClerk().session?.getToken()) ?? null,
          url,
        })
      : unconfigured;
  }

  return library;
};
