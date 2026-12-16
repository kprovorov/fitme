/**
 * What the capture build (ADR 0031) and its fixture server agree on: the
 * paths the server answers besides `/v1`, and the startup record a Scene
 * hands the app at launch. Imported by both sides, so it holds no React
 * Native and no Node import.
 */
import { z } from "zod";

/**
 * The fixture server's port. Baked into the capture build (its
 * `EXPO_PUBLIC_API_URL`), so it never moves at run time; picked away from the
 * local apps' 3000–3005 and Metro's 8081, since other worktrees share the Mac.
 */
export const CAPTURE_PORT = 48_731;

/** The fixture server's origin, loopback only. */
export const CAPTURE_ORIGIN = `http://127.0.0.1:${CAPTURE_PORT}`;

/** The paths the server answers besides the Public API's `/v1`. */
export const CAPTURE_PATHS = {
  /** The runner reads back every request and report (`CaptureLedger`). */
  ledger: "/capture/ledger",
  /** Every capture-only media file a Scene serves (the Profile photo). */
  media: "/capture/media/",
  /** The app reports what it cleared, a blocked request or a failure. */
  report: "/capture/report",
  /** The runner picks the Scene, which resets every row first. */
  scene: "/capture/scene",
  /** The app reads the Scene's startup record before anything renders. */
  startup: "/capture/startup",
} as const;

/** The Library clips' frame rate: every one is 30 frames a second. */
export const CLIP_FRAMES_PER_SECOND = 30;

/**
 * How far a held clip's position may be from its frame: half a frame, so
 * the frame drawn is the one asked for.
 */
export const HALF_FRAME_SECONDS = 1 / (2 * CLIP_FRAMES_PER_SECOND);

/** Deadline for the native player to draw and hold the requested frame. */
export const HOLD_TIMEOUT_MS = 45_000;

/** Where a Fitme Pro Subscription stands, as the fake RevenueCat has it. */
export const captureProStates = [
  "free",
  "renewing",
  "trial",
  "cancelled",
  "lifetime",
  "promotional",
] as const;

/**
 * A Scene's startup record: who is signed in, what they pay for, where the
 * app opens and what its clock and media show. Extend it here (and in its
 * schema) when a Scene needs another control; the app ignores nothing it
 * doesn't know, since the schema is strict.
 */
export const captureStartupSchema = z.strictObject({
  /**
   * Holds the clock still from the moment one of the app's own writes is
   * answered, then moves it on once by `advanceSeconds` (`app/clock-hold.ts`):
   * what that write started, a rest's countdown, then reads the same on every
   * run. `null` lets the clock run on from `now`.
   */
  clockHold: z
    .strictObject({
      /** The write, as the app sends it to the fixture server. */
      after: z.strictObject({
        method: z.enum(["DELETE", "PATCH", "POST", "PUT"]),
        path: z.string().startsWith("/v1/"),
      }),
      advanceSeconds: z.number().positive(),
    })
    .nullable(),
  /** Counts the Scenes the runner picked, so each launch is told apart. */
  launch: z.int().positive(),
  /** Frames for the media a Scene shows. */
  media: z.strictObject({
    /**
     * Where every Exercise clip is held paused, `null` to let it play: the
     * player seeks there with zero tolerance when ready, and reports the
     * clip `held` there or `failed` (`captureReportSchema`'s `video`).
     */
    videoSeconds: z.number().nonnegative().nullable(),
  }),
  /** The instant the app's clock starts at; it runs on from there. */
  now: z.iso.datetime(),
  pro: z.enum(captureProStates),
  /** The route the app opens on, pushed over the Workout tab. */
  route: z.string().startsWith("/"),
  scene: z.string().min(1),
  /** The simulated Clerk User: made up in this repository, never a real one. */
  user: z.strictObject({
    createdAt: z.iso.datetime(),
    email: z.email(),
    firstName: z.string().min(1),
    /**
     * Their Profile photo, served by the fixture server. Never left out:
     * without one the fake Clerk User shows Clerk's default picture, which
     * the image view would load from Clerk, off this machine.
     */
    imageUrl: z.url(),
    lastName: z.string().min(1),
  }),
});

export type CaptureStartup = z.infer<typeof captureStartupSchema>;

/** What the app reports to the server, so the runner can fail the capture. */
export const captureReportSchema = z.discriminatedUnion("kind", [
  /** The storage a launch found and cleared: names only, never values. */
  z.strictObject({
    documents: z.array(z.string()),
    kind: z.literal("cleared"),
    launch: z.int().positive(),
    storageKeys: z.array(z.string()),
  }),
  /** A request the capture build refused to send off this machine. */
  z.strictObject({
    kind: z.literal("blocked"),
    url: z.string(),
  }),
  /** Something the capture build couldn't do (a startup that failed). */
  z.strictObject({
    kind: z.literal("failure"),
    message: z.string(),
  }),
  /**
   * The language and region the app launched in, as iOS gave them to it
   * (expo-localization) and as the app resolved them: the runner checks them
   * against the capture's App language and folder.
   */
  z.strictObject({
    /** The App language the app's text is in (`i18n.language`). */
    appLanguage: z.string(),
    kind: z.literal("locale"),
    /** The device's first preferred language, as iOS reports it (`uk-UA`). */
    languageTag: z.string(),
    launch: z.int().positive(),
    /** The device's region (`UA`), `null` when iOS names none. */
    regionCode: z.string().nullable(),
    /** The device's clock, `null` when iOS doesn't say. */
    uses24hourClock: z.boolean().nullable(),
  }),
  /**
   * An image the app drew on screen (`displayed`, expo-image's `onDisplay`)
   * or couldn't load (`failed`), by its URL's path on the fixture server:
   * the runner waits for a Scene's media to be shown, not just fetched.
   */
  z.strictObject({
    kind: z.literal("media"),
    path: z.string().startsWith("/"),
    status: z.enum(["displayed", "failed"]),
  }),
  /**
   * A clip from the fixture server held at the Scene's frame (`held`: a
   * frame drawn, the player paused, its position read back at the frame) or
   * that couldn't be (`failed`: the clip didn't load or the seek never
   * landed), by its URL's path (`null` for a clip off the fixture server),
   * with the position the player read back.
   */
  z.strictObject({
    kind: z.literal("video"),
    path: z.string().startsWith("/").nullable(),
    seconds: z.number().nullable(),
    status: z.enum(["held", "failed"]),
  }),
]);

export type CaptureReport = z.infer<typeof captureReportSchema>;
