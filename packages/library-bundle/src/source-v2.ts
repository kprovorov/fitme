import { libraryBundleSource } from "./source";
import type { BlobGet, BundleSource } from "./source";

export type { BlobGet, BundleSource } from "./source";

/** The variables the old `./v2/source` reads (`process.env`). */
export interface BundleV2SourceEnv {
  BLOB_STORE_ID?: string;
  /** Outside production: the bundle to read. */
  LIBRARY_V2_BUNDLE?: string;
  VERCEL_ENV?: string;
}

/**
 * `libraryBundleSource` under its old `./v2/source` name, reading the bundle
 * from LIBRARY_V2_BUNDLE (never LIBRARY_BUNDLE) outside production, kept
 * until the Public API, MCP and Arnold import `./source` and their
 * environments are renamed (ADR 0030). Deleted in the package's final cleanup.
 */
export const libraryV2BundleSource = ({
  env,
  getBlob,
  readText,
}: {
  env: BundleV2SourceEnv;
  getBlob?: BlobGet;
  readText?: (file: string) => Promise<string>;
}): BundleSource =>
  libraryBundleSource({
    env: {
      BLOB_STORE_ID: env.BLOB_STORE_ID,
      LIBRARY_BUNDLE: env.LIBRARY_V2_BUNDLE,
      VERCEL_ENV: env.VERCEL_ENV,
    },
    getBlob,
    readText,
  });
