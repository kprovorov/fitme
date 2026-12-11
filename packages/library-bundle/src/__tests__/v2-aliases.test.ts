import { describe, expect, it } from "vitest";

import * as library from "../library";
import * as libraryV2 from "../library-v2";
import * as schema from "../schema";
import * as schemaV2 from "../schema-v2";
import { libraryV2BundleSource } from "../source-v2";

const BUNDLE = { exercises: [], version: 2 };

/** A file reader recording what it read, answering `BUNDLE`. */
const recordingReader = () => {
  const read: string[] = [];

  const readText = (file: string) => {
    read.push(file);

    return Promise.resolve(JSON.stringify(BUNDLE));
  };

  return { read, readText };
};

const noBlob = () => Promise.reject(new Error("called Blob"));

describe("the ./v2 aliases", () => {
  it("are the root exports under their old names", () => {
    expect({
      BUNDLE_V2_VERSION: schemaV2.BUNDLE_V2_VERSION,
      BundleV2Exercise: schemaV2.BundleV2Exercise,
      BundleV2ExerciseText: schemaV2.BundleV2ExerciseText,
      createLibraryV2: libraryV2.createLibraryV2,
      LIBRARY_V2_BLOB: schemaV2.LIBRARY_V2_BLOB,
      LIBRARY_V2_LOAD_TIMEOUT_MS: libraryV2.LIBRARY_V2_LOAD_TIMEOUT_MS,
      LibraryBundleV2: schemaV2.LibraryBundleV2,
    }).toStrictEqual({
      BUNDLE_V2_VERSION: schema.BUNDLE_VERSION,
      BundleV2Exercise: schema.BundleExercise,
      BundleV2ExerciseText: schema.BundleExerciseText,
      createLibraryV2: library.createLibrary,
      LIBRARY_V2_BLOB: schema.LIBRARY_BLOB,
      LIBRARY_V2_LOAD_TIMEOUT_MS: library.LIBRARY_LOAD_TIMEOUT_MS,
      LibraryBundleV2: schema.LibraryBundle,
    });
  });

  it("./v2/source reads LIBRARY_V2_BUNDLE outside production", async () => {
    const reader = recordingReader();

    const source = libraryV2BundleSource({
      env: { LIBRARY_V2_BUNDLE: "/bundles/library-v2.json" },
      getBlob: noBlob,
      readText: reader.readText,
    });

    await expect(source.load()).resolves.toStrictEqual(BUNDLE);
    expect(reader.read).toStrictEqual(["/bundles/library-v2.json"]);
  });

  it("./v2/source never reads LIBRARY_BUNDLE, answering the fixture without LIBRARY_V2_BUNDLE", async () => {
    const reader = recordingReader();

    const source = libraryV2BundleSource({
      // SAFETY: a variable the v2 env doesn't declare, set as process.env would
      env: { LIBRARY_BUNDLE: "/bundles/library.json" } as never,
      getBlob: noBlob,
      readText: reader.readText,
    });

    await expect(source.load()).resolves.toMatchObject({ version: 2 });
    expect(reader.read).toStrictEqual([]);
  });

  it("./v2/source reads exercises.json from Blob in production", async () => {
    const calls: string[] = [];

    const source = libraryV2BundleSource({
      env: { BLOB_STORE_ID: "store_1", VERCEL_ENV: "production" },
      getBlob: (pathname) => {
        calls.push(pathname);

        return Promise.resolve({
          stream: Response.json(BUNDLE).body as ReadableStream<Uint8Array>,
        });
      },
    });

    await expect(source.load()).resolves.toStrictEqual(BUNDLE);
    expect(calls).toStrictEqual(["exercises.json"]);
  });
});
