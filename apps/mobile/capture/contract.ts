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
  /** Counts the Scenes the runner picked, so each launch is told apart. */
  launch: z.int().positive(),
  /** Frames for the media a Scene shows. */
  media: z.strictObject({
    /** Where every Exercise clip is held paused, `null` to let it play. */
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
]);

export type CaptureReport = z.infer<typeof captureReportSchema>;
