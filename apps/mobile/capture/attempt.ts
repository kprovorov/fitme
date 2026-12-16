/**
 * The capture run's one-attempt command (`scripts/marketing-run.mjs`, the
 * marketing screenshots' README, Running a capture), started through
 * `capture/attempt.sh` in the attempt's own directory. It reads the capture
 * from `MARKETING_*` and its private inputs from `SCREENSHOTS_*`, and writes
 * `bare.png`, or a `reason` code and a non-zero exit. What it prints names
 * Scenes, App languages, slugs and paths only. The run discards it, so each
 * attempt's outcome is also added to `attempts.log` beside the capture app,
 * the one record of why an attempt the run retried failed.
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { isAppLanguage } from "@fitme/core";
import { z } from "zod";

import { CAPTURE_PORT } from "./contract";
import { runAttempt } from "./driver/attempt";
import { runCommand } from "./driver/commands";
import { reasonOf } from "./driver/reasons";
import type { AttemptReason } from "./driver/reasons";
import { startFixtureServer } from "./server/fixture-server";
import { captureScenes } from "./server/scenes";

// oxlint-disable-next-line unicorn/prefer-module -- tsx runs this as CommonJS, where `import.meta` is empty
const CAPTURE_DIR = __dirname;
const APP_DIR = path.join(CAPTURE_DIR, "..");

const CACHE_DIR = path.join(APP_DIR, "node_modules", ".cache", "capture");

/** The capture app `capture/build.sh` leaves, unless `CAPTURE_APP` names one. */
const DEFAULT_APP = path.join(CACHE_DIR, "FitmeCapture.app");

/**
 * Every attempt's outcome, a line per problem, kept across runs. It keeps
 * the message only of the reasons whose messages hold nothing from the
 * Library snapshot (no slug, no path): the rest by reason and fixed diagnostic only.
 */
const ATTEMPTS_LOG = path.join(CACHE_DIR, "attempts.log");

const LOGGED_MESSAGES: ReadonlySet<AttemptReason> = new Set([
  "app-crashed",
  "device-unavailable",
  "loading",
  "wrong-language",
]);

/** Adds the lines to the attempts log, never failing the attempt on it. */
const log = (lines: readonly string[]) => {
  try {
    mkdirSync(CACHE_DIR, { recursive: true });
    const at = new Date().toISOString();
    appendFileSync(
      ATTEMPTS_LOG,
      lines.map((line) => `${at} ${line}\n`).join("")
    );
  } catch {
    console.error("capture: couldn't add to the attempts log");
  }
};

const envSchema = z.object({
  CAPTURE_APP: z.string().min(1).default(DEFAULT_APP),
  MARKETING_APP_LANGUAGE: z.string().refine(isAppLanguage),
  MARKETING_ATTEMPT: z.string().regex(/^\d+$/u).optional(),
  MARKETING_ATTEMPT_DIR: z.string().min(1).optional(),
  MARKETING_FOLDER: z.string().min(1),
  MARKETING_REGION: z.string().regex(/^[A-Z]{2}$/u),
  MARKETING_SCENE: z.string().min(1),
  /** The athlete's email, a GitHub Actions secret: never printed. */
  SCREENSHOTS_ATHLETE_EMAIL: z.email(),
  /** The `prepare`d Library snapshot (`scripts/marketing-library.mjs`). */
  SCREENSHOTS_LIBRARY_SNAPSHOT: z.string().min(1),
});

/**
 * The root scripts the attempt runs on: ES modules (one awaits at its top
 * level), so the app's CommonJS loads them asynchronously.
 */
const loadScripts = async () => {
  const [library, content, png] = await Promise.all([
    import("../../../scripts/marketing-library.mjs"),
    import("../../../scripts/marketing-content.mjs"),
    import("../../../scripts/png-pixels.mjs"),
  ]);

  return {
    decodePng: png.decodePng,
    loadSceneContent: content.loadSceneContent,
    loadSnapshot: library.loadSnapshot,
    serveMedia: library.serveMedia,
  };
};

const main = async () => {
  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    // Names only: a value could be private.
    const names = parsed.error.issues.map((issue) => issue.path.join("."));
    console.error(`capture: missing or invalid ${names.join(", ")}`);

    return 1;
  }

  const env = parsed.data;
  const dir = env.MARKETING_ATTEMPT_DIR ?? process.cwd();
  const scripts = await loadScripts();
  const library = scripts.loadSnapshot(env.SCREENSHOTS_LIBRARY_SNAPSHOT);

  const target = {
    appLanguage: env.MARKETING_APP_LANGUAGE,
    folder: env.MARKETING_FOLDER,
    region: env.MARKETING_REGION,
    scene: env.MARKETING_SCENE,
  };

  const result = await runAttempt(target, {
    app: env.CAPTURE_APP,
    decodePng: scripts.decodePng,
    dir,
    flowsDir: path.join(CAPTURE_DIR, "flows", "scenes"),
    run: runCommand,
    sleep: async (ms) => {
      await sleep(ms);
    },
    startServer: () =>
      startFixtureServer({
        inputs: {
          content: (capture) =>
            scripts.loadSceneContent(
              { ...capture, scene: target.scene },
              { email: env.SCREENSHOTS_ATHLETE_EMAIL }
            ),
          library,
        },
        port: CAPTURE_PORT,
        scenes: captureScenes,
        serveMedia: scripts.serveMedia,
      }),
  });

  const attempt = env.MARKETING_ATTEMPT ?? "by hand";
  const where = `${target.scene} in ${target.appLanguage} (${target.folder}), attempt ${attempt}`;

  if (result.ok) {
    console.error(`capture: ${where}: captured`);
    log([`capture: ${where}: captured`]);

    return 0;
  }

  for (const { message, reason } of result.problems) {
    console.error(`capture: ${where}: ${reason}: ${message}`);
  }

  log(
    result.problems.map(({ detail, message, reason }) =>
      LOGGED_MESSAGES.has(reason)
        ? `capture: ${where}: ${reason}: ${message}`
        : `capture: ${where}: ${reason}${detail ? `: ${detail}` : ""}`
    )
  );

  const reason = reasonOf(result.problems);

  if (reason !== null) {
    writeFileSync(path.join(dir, "reason"), `${reason}\n`);
  }

  return 1;
};

// A function, not top-level await: tsx runs this as CommonJS.
const start = async () => {
  try {
    process.exitCode = await main();
  } catch (error) {
    const line = `capture: the attempt failed: ${error instanceof Error ? error.name : "unknown error"}`;
    console.error(line);
    log([line]);
    process.exitCode = 1;
  }
};

void start();
