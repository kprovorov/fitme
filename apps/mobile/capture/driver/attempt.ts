/**
 * One attempt at one capture (a Scene in an App language), the contract of
 * `scripts/marketing-run.mjs`: on the capture device, from a fresh install
 * and a fresh fixture server, launch the Scene through Maestro, wait for its
 * content, its images and a still screen, check it, and either write the
 * Bare screenshot or say why not. It never retries: the run does.
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { AppLanguage } from "@fitme/core";
import { createI18n } from "@fitme/i18n";

import { HOLD_TIMEOUT_MS } from "../contract";
import type { FixtureServer, ScenePick } from "../server/fixture-server";
import { SceneUnavailableError } from "../server/scene";
import type { ExpectedVideo, SceneExpectation } from "../server/scene";
import { blankClipProblems } from "./clip";
import type { RunCommand } from "./commands";
import {
  findDevice,
  installApp,
  iosLocaleOf,
  prepareDevice,
  terminateApp,
} from "./device";
import { attemptFlow, CAPTURE_BUNDLE_ID } from "./flow";
import {
  launchProblems,
  ledgerProblems,
  localeProblems,
  mediaProblems,
  videoProblems,
} from "./ledger";
import { AttemptFailureError, failAttempt } from "./reasons";
import type { AttemptProblem } from "./reasons";
import { checkScreen, parseHierarchy } from "./screen";

/** The Bare screenshot's size in pixels: the iPhone 18 Pro's at 3×. */
export const BARE_SIZE = { height: 2622, width: 1206 } as const;

/** What a decoded PNG is to the attempt (`scripts/png-pixels.mjs`). */
export interface DecodedImage {
  readonly alpha: boolean;
  readonly height: number;
  readonly pixels: Uint8Array;
  readonly width: number;
}

/** What one attempt captures. */
export interface AttemptTarget {
  readonly appLanguage: AppLanguage;
  /** The device's language with its region (`zh-Hant-TW`). */
  readonly folder: string;
  readonly region: string;
  readonly scene: string;
}

/** What one attempt runs with: a test answers every one of them. */
export interface AttemptDependencies {
  /** The capture app, built by `capture/build.sh`. */
  readonly app: string;
  /** The attempt's own directory: the flow, the screenshots, `bare.png`. */
  readonly dir: string;
  readonly decodePng: (bytes: Buffer) => DecodedImage;
  /** The Scenes' own flows, by id (`flows/scenes`). */
  readonly flowsDir: string;
  readonly run: RunCommand;
  readonly sleep: (ms: number) => Promise<void>;
  /** Starts the fixture server with the capture's inputs. */
  readonly startServer: () => Promise<FixtureServer>;
}

/** How a finished attempt went. */
export type AttemptResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly problems: readonly AttemptProblem[] };

// XCTest startup alone can take five minutes on a hosted Mac. Allow time
// for the interactions and waits after the driver connects.
const FLOW_TIMEOUT_MS = 420_000;
const HIERARCHY_TIMEOUT_MS = 300_000;
const STARTUP_TIMEOUT_MS = 60_000;
const STARTUP_POLL_MS = 500;
const SCREEN_READS = 3;

/**
 * How long the screen may take to stop moving, a screenshot a second, and
 * how many in a row must match: two can catch a change between its steps.
 */
const SETTLE_TRIES = 15;
const SETTLE_INTERVAL_MS = 1000;
const SETTLED_SHOTS = 3;

/**
 * How long the images on screen may take to report themselves shown, and a
 * clip to report itself held: it loads, seeks and draws first.
 */
const MEDIA_TRIES = 10;
const MEDIA_INTERVAL_MS = 500;

// Allow time for the final report to reach the fixture server.
const VIDEO_TRIES =
  Math.ceil(HOLD_TIMEOUT_MS / MEDIA_INTERVAL_MS) + MEDIA_TRIES;

/** The tab titles in the App language: where the tab bar is. */
const tabTitlesOf = (appLanguage: AppLanguage) => {
  const i18n = createI18n(appLanguage);

  return [
    i18n.t("tabs.workout"),
    i18n.t("tabs.history"),
    i18n.t("tabs.arnold"),
    i18n.t("tabs.library"),
  ];
};

const pick = (
  server: FixtureServer,
  { appLanguage, folder, scene }: AttemptTarget
): ScenePick => {
  try {
    return server.pickScene(scene, { appLanguage, folder });
  } catch (error) {
    // Its own words name only Scenes, App languages and slugs; anything
    // else (the content's loader refusing, a malformed snapshot) by name.
    return failAttempt(
      "missing-content",
      error instanceof SceneUnavailableError
        ? error.message
        : `the Scene's content didn't load (${error instanceof Error ? error.name : "unknown error"})`
    );
  }
};

const isAppRunning = async (run: RunCommand, udid: string) => {
  const listed = await run("xcrun", [
    "simctl",
    "spawn",
    udid,
    "launchctl",
    "list",
  ]);

  return listed.stdout.includes(`UIKitApplication:${CAPTURE_BUNDLE_ID}`);
};

const samePixels = (a: DecodedImage, b: DecodedImage) =>
  a.width === b.width &&
  a.height === b.height &&
  Buffer.compare(a.pixels, b.pixels) === 0;

/**
 * Screenshots until `SETTLED_SHOTS` in a row decode to the same pixels:
 * fonts loaded, images faded in, nothing scrolling. Answers the last one's
 * bytes, or `null` for a screen that never stopped changing.
 */
const settledScreenshot = async (
  { decodePng, dir, run, sleep }: AttemptDependencies,
  udid: string
): Promise<Buffer | null> => {
  let previous: DecodedImage | null = null;
  let matching = 0;

  for (let shot = 1; shot <= SETTLE_TRIES; shot += 1) {
    const file = path.join(dir, `screen-${shot}.png`);

    // oxlint-disable-next-line eslint/no-await-in-loop -- one after another, by design
    const taken = await run("xcrun", [
      "simctl",
      "io",
      udid,
      "screenshot",
      "--type=png",
      file,
    ]);

    if (taken.status !== 0) {
      failAttempt("device-unavailable", "simctl couldn't take a screenshot");
    }

    // oxlint-disable-next-line eslint/no-await-in-loop -- one after another, by design
    const bytes = await readFile(file);
    const image = decodePng(bytes);

    matching = previous && samePixels(previous, image) ? matching + 1 : 1;

    if (matching === SETTLED_SHOTS) {
      return bytes;
    }

    previous = image;
    // oxlint-disable-next-line eslint/no-await-in-loop -- one after another, by design
    await sleep(SETTLE_INTERVAL_MS);
  }

  return null;
};

/** The Bare screenshot's own rules: the native size, fully opaque. */
const bareProblems = (image: DecodedImage): AttemptProblem[] => {
  if (image.width !== BARE_SIZE.width || image.height !== BARE_SIZE.height) {
    return [
      {
        message: `the screenshot is ${image.width}×${image.height}, not ${BARE_SIZE.width}×${BARE_SIZE.height}`,
        reason: "device-unavailable",
      },
    ];
  }

  const opaque = image.pixels.every(
    (value, index) => !image.alpha || index % 4 !== 3 || value === 255
  );

  return opaque
    ? []
    : [
        {
          message: "the screenshot isn't opaque",
          reason: "device-unavailable",
        },
      ];
};

/**
 * Waits for the images on screen to report themselves shown, and the clip,
 * if the Scene shows one, held at its frame.
 */
const awaitMedia = async (
  { sleep }: AttemptDependencies,
  server: FixtureServer,
  launch: number,
  { paths, video }: { paths: readonly string[]; video: ExpectedVideo | null }
): Promise<AttemptProblem[]> => {
  const problemsNow = () => {
    const ledger = server.ledger();

    return [
      ...mediaProblems(ledger, launch, paths),
      ...(video ? videoProblems(ledger, launch, video) : []),
    ];
  };

  const tries = video ? VIDEO_TRIES : MEDIA_TRIES;
  let problems = problemsNow();

  for (let tried = 1; tried < tries && problems.length > 0; tried += 1) {
    // The player reports only once. A failed hold cannot recover this launch.
    if (
      problems.some(
        ({ detail }) =>
          detail === "video-load-failed" || detail === "video-hold-failed"
      )
    ) {
      break;
    }

    // oxlint-disable-next-line eslint/no-await-in-loop -- polls the ledger until the media has shown
    await sleep(MEDIA_INTERVAL_MS);
    problems = problemsNow();
  }

  return problems;
};

// A launch-only flow can finish before the app even asks for its Scene.
// The app reports its locale just before rendering the first route.
const awaitStartup = async (
  { sleep }: AttemptDependencies,
  server: FixtureServer,
  launch: number
) => {
  for (let ms = 0; ms < STARTUP_TIMEOUT_MS; ms += STARTUP_POLL_MS) {
    if (
      server
        .ledger()
        .reports.some(
          (report) =>
            report.launch === launch &&
            (report.kind === "locale" || report.kind === "failure")
        )
    ) {
      return;
    }

    // oxlint-disable-next-line eslint/no-await-in-loop -- wait for this launch's report
    await sleep(STARTUP_POLL_MS);
  }
};

const readHierarchy = async (run: RunCommand, udid: string) => {
  const dumped = await run("maestro", ["--device", udid, "hierarchy"], {
    timeoutMs: HIERARCHY_TIMEOUT_MS,
  });

  const start = dumped.stdout.indexOf("{");

  if (dumped.status !== 0 || start === -1) {
    return failAttempt("app-crashed", "Maestro couldn't read the screen");
  }

  try {
    return parseHierarchy(dumped.stdout.slice(start));
  } catch {
    return failAttempt(
      "app-crashed",
      "Maestro's view of the screen is unreadable"
    );
  }
};

/**
 * A Conversation can still be streaming or a list mounting its rows.
 * Recheck the whole screen without relaunching or repeating gestures.
 * Never combine elements or media requirements from different reads.
 */
const awaitScreen = async (
  { run, sleep }: AttemptDependencies,
  udid: string,
  expectation: SceneExpectation,
  language: AppLanguage
) => {
  const tabs = tabTitlesOf(language);

  const read = async () =>
    checkScreen(await readHierarchy(run, udid), expectation, tabs);

  let screen = await read();

  for (let count = 1; count < SCREEN_READS; count += 1) {
    if (!screen.problems.some(({ reason }) => reason === "missing-content")) {
      break;
    }

    // oxlint-disable-next-line eslint/no-await-in-loop -- allow the route to finish rendering
    await sleep(1000);
    // oxlint-disable-next-line eslint/no-await-in-loop -- check the new hierarchy on its own
    screen = await read();
  }

  return screen;
};

const runFlow = async (
  run: RunCommand,
  udid: string,
  flow: string,
  dir: string
) => {
  const flowed = await run(
    "maestro",
    [
      "--device",
      udid,
      "test",
      flow,
      "--debug-output",
      path.join(dir, "maestro"),
    ],
    { timeoutMs: FLOW_TIMEOUT_MS }
  );

  if (flowed.status === null) {
    failAttempt(
      "device-unavailable",
      "Maestro timed out running the Scene flow"
    );
  }

  return flowed.status;
};

const flowProblem = (
  status: number,
  interaction: string | null
): AttemptProblem =>
  interaction
    ? {
        detail: "interaction-flow-failed",
        message: `Maestro's Scene flow ended with status ${status}`,
        reason: "missing-content",
      }
    : {
        message: `Maestro's launch flow ended with status ${status}`,
        reason: "device-unavailable",
      };

/**
 * Runs the attempt to its end. A problem found on the way that makes the
 * rest pointless ends it at once; otherwise everything is checked, so the
 * reason recorded is the cause rather than what it caused.
 */
const capture = async (
  target: AttemptTarget,
  dependencies: AttemptDependencies,
  server: FixtureServer
): Promise<AttemptProblem[]> => {
  const { app, dir, flowsDir, run } = dependencies;

  if (!existsSync(app)) {
    failAttempt("device-unavailable", "no capture app; run capture/build.sh");
  }

  const { region } = iosLocaleOf(target.folder);

  if (region !== target.region) {
    failAttempt(
      "wrong-language",
      `the folder ${target.folder} names the region ${region}, not ${target.region}`
    );
  }

  const udid = await findDevice(run);

  // Before the Scene is picked: whatever an earlier attempt's app asks for
  // until it's gone counts for no launch of this one.
  await terminateApp(run, { bundleId: CAPTURE_BUNDLE_ID, udid });
  const { expect: expectation, startup } = pick(server, target);

  if (expectation === null) {
    failAttempt(
      "missing-content",
      `the Scene "${target.scene}" sets no expectation`
    );
  }

  await prepareDevice(run, {
    capturedAt: startup.now,
    folder: target.folder,
    udid,
  });
  await installApp(run, { app, bundleId: CAPTURE_BUNDLE_ID, udid });

  const sceneFlow = path.join(flowsDir, `${target.scene}.yaml`);
  const interaction = existsSync(sceneFlow) ? sceneFlow : null;
  const flow = path.join(dir, "attempt.yaml");
  await writeFile(flow, attemptFlow(interaction));

  const status = await runFlow(run, udid, flow, dir);

  const { launch } = startup;

  if (status === 0) {
    await awaitStartup(dependencies, server, launch);
  }

  const launched = launchProblems(server.ledger(), launch);

  if (launched.length > 0) {
    return status === 0
      ? launched
      : [...launched, flowProblem(status, interaction)];
  }

  const problems: AttemptProblem[] = [
    ...localeProblems(server.ledger(), launch, {
      appLanguage: target.appLanguage,
      folder: iosLocaleOf(target.folder).language,
      region: target.region,
    }),
  ];

  if (!(await isAppRunning(run, udid))) {
    return [
      ...problems,
      {
        message: "the app isn't running after its flow",
        reason: "app-crashed",
      },
    ];
  }

  if (status !== 0) {
    return [
      ...problems,
      ...ledgerProblems(server.ledger(), launch),
      flowProblem(status, interaction),
    ];
  }

  const screen = await awaitScreen(
    dependencies,
    udid,
    expectation,
    target.appLanguage
  );

  // Every image on screen shown and the clip held before the screenshot,
  // which then waits for their fades: a thumbnail late to decode or a clip
  // still seeking never makes it into a capture.
  const media = await awaitMedia(dependencies, server, launch, {
    paths: screen.media,
    video: expectation.video,
  });

  const canCapture = media.length === 0 && screen.problems.length === 0;

  const screenshot = canCapture
    ? await settledScreenshot(dependencies, udid)
    : null;

  problems.push(
    ...ledgerProblems(server.ledger(), launch),
    ...screen.problems,
    ...media
  );

  if (canCapture && screenshot === null) {
    problems.push({
      message: "the screen never stopped changing",
      reason: "loading",
    });
  }

  if (screenshot && problems.length === 0) {
    const image = dependencies.decodePng(screenshot);
    const { video } = expectation;
    const clip = video ? screen.bounds.get(video.element) : undefined;

    const shown = [
      ...bareProblems(image),
      ...(video && clip ? blankClipProblems(image, clip, video.path) : []),
    ];

    if (shown.length === 0) {
      await writeFile(path.join(dir, "bare.png"), screenshot);
    }

    return shown;
  }

  return problems;
};

/** Starts the fixture server, failing the attempt when it can't. */
const startServer = async (dependencies: AttemptDependencies) => {
  try {
    return await dependencies.startServer();
  } catch {
    return failAttempt(
      "device-unavailable",
      "the fixture server couldn't start (is its port taken?)"
    );
  }
};

/** Runs one attempt, the fixture server started and closed around it. */
export const runAttempt = async (
  target: AttemptTarget,
  dependencies: AttemptDependencies
): Promise<AttemptResult> => {
  try {
    const server = await startServer(dependencies);

    try {
      const problems = await capture(target, dependencies, server);

      return problems.length === 0 ? { ok: true } : { ok: false, problems };
    } finally {
      await server.close();
    }
  } catch (error) {
    if (error instanceof AttemptFailureError) {
      return { ok: false, problems: error.problems };
    }

    // A tool missing or answering what it can't read (`maestro` not
    // installed, `simctl` printing no JSON): the Mac can't capture. By the
    // error's name alone, which never holds what it was reading.
    return {
      ok: false,
      problems: [
        {
          message: `the attempt failed (${error instanceof Error ? error.name : "unknown error"})`,
          reason: "device-unavailable",
        },
      ],
    };
  }
};
