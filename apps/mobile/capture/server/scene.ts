import type { serveExercises } from "../../test-utils/fake-exercises";
import type { backend } from "../../test-utils/fake-public-api";
import type { CaptureStartup } from "../contract";

/** What a Scene gets to set itself up with, every row reset before. */
export interface SceneContext {
  /** The fake Public API's rows (`test-utils/fake-public-api.ts`). */
  readonly backend: typeof backend;
  /** The fixture server's origin: every URL a Scene hands out is on it. */
  readonly origin: string;
  /** Serves Exercises from `/v1/exercises`, their media on `origin`. */
  readonly serveExercises: (
    exercises: Parameters<typeof serveExercises>[0]
  ) => void;
}

/** What a Scene sets up: its startup record and the media it serves. */
export interface ScenePreparation {
  /** Files served at `/capture/media/<name>`, by name. */
  readonly media: Readonly<Record<string, Uint8Array>>;
  /** The startup record, but for what the server fills in itself. */
  readonly startup: Omit<CaptureStartup, "launch" | "scene">;
}

/**
 * A Scene (`GLOSSARY.md`): one module under `scenes/`, registered in
 * `scenes/index.ts`. `prepare` seeds the rows it shows and answers where the
 * app opens and with what; the server resets everything before it runs, so
 * a Scene starts the same whatever ran before it.
 */
export interface CaptureScene {
  readonly id: string;
  readonly prepare: (context: SceneContext) => ScenePreparation;
}
