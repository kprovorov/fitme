import { createLibrary } from "@fitme/library-bundle/library";
import type { Library } from "@fitme/library-bundle/library";
import { libraryBundleSource } from "@fitme/library-bundle/source";

export type { Library } from "@fitme/library-bundle/library";

/**
 * Where media URLs point when `SUPABASE_URL` is unset outside production
 * (local runs, tests): a made-up project, so an Exercise still answers.
 */
export const PLACEHOLDER_SUPABASE_URL = "https://placeholder.supabase.co";

/**
 * The media URLs' Supabase project: production never serves a placeholder's
 * dead links, so there an unset `SUPABASE_URL` fails the load (reported),
 * and the tools answer "Library unavailable" until it's set.
 */
const supabaseUrlFromEnv = () => {
  const url = process.env.SUPABASE_URL;

  if (url) {
    return url;
  }

  if (process.env.VERCEL_ENV === "production") {
    return null;
  }

  return PLACEHOLDER_SUPABASE_URL;
};

/**
 * The instance's Library (ADR 0022), which `list_exercises`, `get_exercise`
 * the reads' Exercise names and the Plan writes' slug check come from, in
 * process: production's
 * `exercises.json` from the private Blob store over Vercel OIDC
 * (`BLOB_STORE_ID`), `LIBRARY_BUNDLE` or the committed made-up fixture
 * anywhere else. Loaded on first use and kept for the life of the instance;
 * a failed load is reported through `reportError` and tried again on the
 * next ask.
 */
export const libraryFromEnv = (
  reportError: (error: Error) => Promise<void>
): Library => {
  const supabaseUrl = supabaseUrlFromEnv();

  const source = libraryBundleSource({
    env: {
      BLOB_STORE_ID: process.env.BLOB_STORE_ID,
      LIBRARY_BUNDLE: process.env.LIBRARY_BUNDLE,
      VERCEL_ENV: process.env.VERCEL_ENV,
    },
  });

  return createLibrary({
    load: () =>
      supabaseUrl
        ? source.load()
        : Promise.reject(
            new Error(
              "SUPABASE_URL is unset: the Library's media URLs have no project"
            )
          ),
    reportError,
    supabaseUrl: supabaseUrl ?? PLACEHOLDER_SUPABASE_URL,
  });
};
