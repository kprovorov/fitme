import { z } from "zod";

import type { serveExercises } from "../../test-utils/fake-exercises";
import type { backend } from "../../test-utils/fake-public-api";
import type { CaptureStartup } from "../contract";
import type { ReplayConversation } from "./arnold-replay";

/**
 * One capture of the run plan (`node scripts/marketing-screenshots.mjs
 * plan`): a Scene in an App language, launched in the folder's iOS language
 * and region (`ca-ES`, `zh-Hant-TW`).
 */
export interface CaptureTarget {
  readonly appLanguage: string;
  readonly folder: string;
}

/** A Library media file the pinned snapshot holds, as its `lookup` finds it. */
export interface SnapshotMedia {
  readonly contentType: string;
  readonly file: string;
  readonly size: number;
}

/**
 * The pinned Library snapshot (`scripts/marketing-library.mjs`' `loadSnapshot`
 * over a `prepare`d directory): its bundle, its manifest and the lookup from a
 * media request's path to its file. Private Library content: it stays outside
 * the repository and never reaches a log or a report.
 */
export interface LibrarySnapshot {
  readonly bundle: unknown;
  readonly lookup: (pathname: string) => SnapshotMedia | null;
  readonly manifest: unknown;
}

/**
 * One Scene's content in one App language (`scripts/marketing-content.mjs`'
 * `loadSceneContent`), read by the Scenes through their own schemas.
 */
export type SceneContentLoader = (capture: CaptureTarget) => unknown;

/** What a capture's Scenes are made from, given when the server starts. */
export interface CaptureInputs {
  /** The Scene content in the capture's App language. */
  readonly content?: SceneContentLoader;
  /** The pinned Library snapshot. */
  readonly library?: LibrarySnapshot;
}

/**
 * A Scene that can't start, saying why in words safe for a log: Scene ids,
 * App languages and Exercise slugs only, never Library text or the email.
 */
export class SceneUnavailableError extends Error {
  override readonly name = "SceneUnavailableError";
}

/** What a Scene gets to set itself up with, every row reset before. */
export interface SceneContext {
  /** The fake Public API's rows (`test-utils/fake-public-api.ts`). */
  readonly backend: typeof backend;
  /** The capture it runs for; `null` when picked without one (the smoke run). */
  readonly capture: CaptureTarget | null;
  /** The capture's Scene content, read through the Scene's own schema. */
  readonly content: () => unknown;
  /** The pinned Library snapshot; throws when the server has none. */
  readonly library: () => LibrarySnapshot;
  /** The fixture server's origin: every URL a Scene hands out is on it. */
  readonly origin: string;
  /**
   * Serves Exercises from `/v1/exercises`, their media on `origin`: made-up
   * ones with one synthetic thumbnail, or, given the pinned snapshot's
   * bundle, the real Library with its own media (a file the snapshot hasn't
   * got is then an unexpected request).
   */
  readonly serveExercises: (
    exercises: Parameters<typeof serveExercises>[0]
  ) => void;
  readonly serveLibrary: (library: LibrarySnapshot) => void;
  /**
   * Replays an Arnold Conversation on eve's routes (`arnold-replay.ts`) in
   * the capture's App language: the request the app must send, and Arnold's
   * answer to it. Throws for a capture-less pick and an incomplete script.
   */
  readonly serveConversation: (conversation: ReplayConversation) => void;
}

/**
 * An element the capture must show: an element whose accessibility text is
 * `label`, or starts with it and a comma (a row read as its name and more),
 * and, given a `testId`, whose test id is that one: what tells two elements
 * that read alike apart (Arnold's single Exercise card from a row of his
 * list card). One with no label of its own (a player, a row's container) is
 * found by its test id alone.
 */
export const expectedElementSchema = z
  .strictObject({
    /** What a problem names it by: an id or slug, never its text. */
    id: z.string().min(1),
    label: z.string().min(1).optional(),
    /**
     * The paths of the images it shows (none, a Library row's thumbnail, a
     * Routine row's five), each of which must have been displayed.
     */
    media: z.array(z.string().startsWith("/")),
    /**
     * The id of an earlier `visible` element it's drawn over on purpose (a
     * badge over a clip), which then isn't an overlay there.
     */
    over: z.string().min(1).optional(),
    /** The element's own test id (React Native's `testID`), if it must have one. */
    testId: z.string().min(1).optional(),
    /**
     * The id of an earlier `visible` element it must sit inside (a badge in
     * its own card), when it must.
     */
    within: z.string().min(1).optional(),
  })
  .refine(({ label, testId }) => label !== undefined || testId !== undefined, {
    error: "an expected element needs a label or a test id",
  });

export type ExpectedElement = z.infer<typeof expectedElementSchema>;

/**
 * A clip the capture must show held at its frame (`media.videoSeconds`): the
 * app's `video` report for this path, `held` there, and its `visible`
 * element (by id) drawing more than one flat colour.
 */
export const expectedVideoSchema = z.strictObject({
  /** The `visible` element the clip is drawn in. */
  element: z.string().min(1),
  /** The clip's URL path on the fixture server: its slug and its oid. */
  path: z.string().startsWith("/"),
  seconds: z.number().nonnegative(),
});

export type ExpectedVideo = z.infer<typeof expectedVideoSchema>;

/**
 * What the runner checks on screen before it takes the screenshot: every
 * `visible` element whole inside the visible area, and the `list` read from
 * its first item, top to bottom, with nothing else in between: its first
 * `required` items whole inside the visible area, and every item on screen
 * with its images displayed; its `video`, held at its frame; and none of its
 * `absent` elements anywhere in the visible area.
 */
export const sceneExpectationSchema = z
  .strictObject({
    /**
     * What must not show: what tells the state the Scene shows from a
     * neighbouring one (a set's Log button on a set that must be locked).
     */
    absent: z.array(expectedElementSchema).optional(),
    list: z
      .strictObject({
        items: z.array(expectedElementSchema).min(1),
        required: z.int().positive(),
      })
      .nullable(),
    video: expectedVideoSchema.nullable(),
    visible: z.array(expectedElementSchema),
  })
  .refine(
    ({ video, visible }) =>
      video === null || visible.some(({ id }) => id === video.element),
    { error: "the video's element isn't one of the visible ones" }
  );

export type SceneExpectation = z.infer<typeof sceneExpectationSchema>;

/** What a Scene sets up: its startup record and the media it serves. */
export interface ScenePreparation {
  /** What the capture must show; none for a Scene that's never captured. */
  readonly expect?: SceneExpectation;
  /** Files served at `/capture/media/<name>`, by name. */
  readonly media: Readonly<Record<string, Uint8Array>>;
  /** The startup record, but for what the server fills in itself. */
  readonly startup: Omit<CaptureStartup, "launch" | "scene">;
}

/**
 * A Scene (`GLOSSARY.md`): one module under `scenes/` exporting it as
 * `scene`, found there by its file (`scenes/index.ts`), with no list to add
 * it to. `prepare` seeds the rows it shows and answers where the app opens,
 * with what and what the capture must show; the server resets everything
 * before it runs, so a Scene starts the same whatever ran before it. Its
 * final interaction, if it has one, is `flows/scenes/<id>.yaml`.
 */
export interface CaptureScene {
  readonly id: string;
  readonly prepare: (context: SceneContext) => ScenePreparation;
}
