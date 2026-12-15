/// <reference types="node" />
/// <reference lib="es2023.array" />

// A capture run: every planned pair through a replaceable one-attempt command,
// each failure retried with fresh state, each Bare screenshot validated and
// framed, and one manifest of what came out. The command is whatever captures
// one Scene in one App language (the Maestro driver on the trusted runner, a
// controlled executable in tests); this file knows nothing of simulators.
//
// The one-attempt contract, which the driver implements:
// - It runs once per attempt, without a shell, with these variables on top of
//   the runner's own environment: MARKETING_SCENE (the Scene id),
//   MARKETING_EXERCISE_SLUG (only for a Scene showing one Exercise),
//   MARKETING_APP_LANGUAGE, MARKETING_FOLDER (the device language with its
//   region, as the folder is named), MARKETING_REGION, MARKETING_ATTEMPT (1 to
//   3) and MARKETING_ATTEMPT_DIR, a new empty directory no other attempt sees,
//   which is also its working directory.
// - It writes the Bare screenshot to bare.png in that directory and exits 0.
// - When it fails it exits non-zero and may write one reason code, alone on
//   the first line of a file named `reason` there (DRIVER_REASONS). A reason
//   file fails the attempt whatever the exit code.
// - The attempt ends when the command exits or runs past its timeout; then
//   its process group is killed, so nothing it started in that group
//   outlives it. A helper it moves into a group or session of its own is the
//   command's to stop.
// - Nothing else it prints or writes is read: its output is discarded and its
//   directory deleted, so no debug output, credential or private file reaches
//   the manifest or the run's output.
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  isObject,
  sha256,
  textOf,
  writeAtomically,
} from "./marketing-files.mjs";
import {
  bareProblems,
  comparePair,
  frameScreenshot,
} from "./marketing-frame.mjs";
import { decodePng, encodePng, PngError } from "./png-pixels.mjs";

/**
 * @typedef {import("./png-pixels.mjs").DecodedPng} DecodedPng
 * @typedef {import("./marketing-screenshots.mjs").Capture} Capture
 * @typedef {import("./marketing-screenshots.mjs").Plan} Plan
 * @typedef {{attempt: number, outcome: "captured" | "failed", problems?: string[], reason?: string}} Attempt
 * @typedef {{path: string, sha256: string}} OutputFile
 * @typedef {{appLanguage: string, attempts: Attempt[], bare: OutputFile | null, exerciseSlug: string | null, folder: string, framed: OutputFile | null, outcome: "captured" | "failed", region: string, scene: string}} CaptureResult
 * @typedef {{device: string, fixtures: string, media: string, sourceCommit: string, tools: Record<string, string>}} Provenance
 * @typedef {Capture & {deviceLanguage: string, exerciseSlug: string | null, region: string}} PlannedCapture
 * @typedef {{command: string[], out: string, timeoutMs: number}} RunOptions
 */

// Every combination gets this many attempts at most: the first and two
// retries, each from fresh state.
export const MAX_ATTEMPTS = 3;

// An attempt still running after this long is stopped and counts as failed.
export const DEFAULT_ATTEMPT_TIMEOUT_SECONDS = 900;

// What the command may say went wrong. Anything else it writes is reported as
// `unreported`, never as its own words.
export const DRIVER_REASONS = new Set([
  "app-crashed",
  "clipped",
  "device-unavailable",
  "loading",
  "missing-content",
  "missing-media",
  "overlay",
  "unexpected-request",
  "wrong-language",
]);

// What the runner itself says went wrong with an attempt.
const NOT_STARTED = "not-started";
const TIMED_OUT = "timed-out";
const UNREPORTED = "unreported";
const NO_SCREENSHOT = "no-screenshot";
const INVALID_SCREENSHOT = "invalid-screenshot";
const DUPLICATE = "duplicate";

const BARE_FILE = "bare.png";
const REASON_FILE = "reason";
const MANIFEST = "manifest.json";

// Environment variables whose values are private: the run refuses to write
// any of them into its manifest or its output.
const PRIVATE_PREFIX = "SCREENSHOTS_";
const MIN_PRIVATE_LENGTH = 4;

const PROVENANCE_KEYS = new Set([
  "device",
  "fixtures",
  "media",
  "sourceCommit",
  "tools",
]);

const COMMIT = /^[0-9a-f]{40}$/u;

// A version or a device name: short, one line, no "@", so neither an email
// address nor a URL with credentials fits.
const LABEL = /^[\w .:+()/-]{1,80}$/u;
const TOOL_NAME = /^[a-z0-9][a-z0-9.-]{0,39}$/u;

/**
 * The values the run must never write out: every SCREENSHOTS_* variable's.
 * @param {NodeJS.ProcessEnv} env The runner's environment.
 * @returns {string[]} The private values.
 */
export const privateValues = (env) =>
  Object.entries(env).flatMap(([name, value]) =>
    name.startsWith(PRIVATE_PREFIX) &&
    value !== undefined &&
    value.length >= MIN_PRIVATE_LENGTH
      ? [value]
      : []
  );

/**
 * @param {string} text Text about to be written.
 * @param {string[]} values Private values.
 * @returns {boolean} Whether it holds one of them.
 */
export const holdsPrivate = (text, values) =>
  values.some((value) => text.includes(value));

/**
 * @param {unknown} value Parsed JSON value.
 * @param {RegExp} pattern What it must match.
 * @returns {string | undefined} The text, when it's text matching it.
 */
const matching = (value, pattern) => {
  const text = textOf(value);

  return text !== undefined && pattern.test(text) ? text : undefined;
};

/**
 * @param {Record<string, unknown>} tools The provenance's `tools`.
 * @param {string[]} problems Collects what's wrong.
 * @returns {Record<string, string>} The tools, by name.
 */
const readTools = (tools, problems) => {
  /** @type {Record<string, string>} */
  const result = {};

  const entries = Object.entries(tools).toSorted(([a], [b]) =>
    a < b ? -1 : Number(a > b)
  );

  if (entries.length === 0) {
    problems.push("tools: names no tool");
  }

  for (const [name, value] of entries) {
    const version = matching(value, LABEL);

    if (!TOOL_NAME.test(name)) {
      problems.push(`tools: ${JSON.stringify(name)} is not a tool name`);
    } else if (version === undefined) {
      problems.push(`tools.${name}: not a version`);
    } else {
      result[name] = version;
    }
  }

  return result;
};

/**
 * Checks a provenance record, as a run's --provenance file gives it or its
 * manifest repeats it. Every field is required and constrained, so nothing but
 * versions and names gets in.
 * @param {unknown} value The parsed record.
 * @param {string} label The name problems give it.
 * @returns {{problems: string[], provenance?: Provenance}} The provenance, or what's wrong.
 */
export const parseProvenance = (value, label) => {
  if (!isObject(value)) {
    return { problems: [`${label}: not an object`] };
  }

  /** @type {string[]} */
  const problems = [];

  for (const key of Object.keys(value)) {
    if (!PROVENANCE_KEYS.has(key)) {
      problems.push(`${key}: unknown key`);
    }
  }

  const sourceCommit = matching(value.sourceCommit, COMMIT);
  const device = matching(value.device, LABEL);
  const fixtures = matching(value.fixtures, LABEL);
  const media = matching(value.media, LABEL);

  if (sourceCommit === undefined) {
    problems.push("sourceCommit: not a full commit hash");
  }

  for (const [key, field] of Object.entries({ device, fixtures, media })) {
    if (field === undefined) {
      problems.push(`${key}: not a short one-line label`);
    }
  }

  const toolVersions = isObject(value.tools)
    ? readTools(value.tools, problems)
    : null;

  if (toolVersions === null) {
    problems.push("tools: not an object of tool versions");
  }

  if (problems.length > 0) {
    return { problems: problems.map((problem) => `${label}: ${problem}`) };
  }

  return {
    problems,
    provenance: {
      device: device ?? "",
      fixtures: fixtures ?? "",
      media: media ?? "",
      sourceCommit: sourceCommit ?? "",
      tools: toolVersions ?? {},
    },
  };
};

/**
 * Reads what the workflow says the run was made from. Every field is
 * required and constrained, so nothing but versions and names gets in.
 * @param {{env: NodeJS.ProcessEnv, file: string}} options The file and the environment.
 * @returns {{problems: string[], provenance?: Provenance}} The provenance, or what's wrong.
 */
export const readProvenance = ({ env, file }) => {
  const label = `--provenance ${file}`;
  let text = "";

  try {
    text = fs.readFileSync(file, "utf-8");
  } catch {
    return { problems: [`${label}: can't read it`] };
  }

  if (holdsPrivate(text, privateValues(env))) {
    return {
      problems: [
        `${label}: holds the value of a private SCREENSHOTS_* variable`,
      ],
    };
  }

  /** @type {unknown} */
  let value;

  try {
    value = JSON.parse(text);
  } catch {
    return { problems: [`${label}: not JSON`] };
  }

  return parseProvenance(value, label);
};

/**
 * The output directory, which must be new or empty, so nothing from before
 * the run can pass for its result.
 * @param {string} out The directory.
 * @returns {string | null} What's wrong with it.
 */
export const prepareOut = (out) => {
  try {
    if (fs.readdirSync(out).length > 0) {
      return `--out: ${out} is not empty`;
    }
  } catch (error) {
    if (error.code !== "ENOENT") {
      return `--out: ${out} can't be read (${error.code ?? "unknown error"})`;
    }
  }

  fs.mkdirSync(out, { recursive: true });

  return null;
};

/**
 * The reason code an attempt left, when it's one the contract knows.
 * @param {string} dir The attempt directory.
 * @returns {string | null} The code, `unreported` for anything else, or null without one.
 */
const reportedReason = (dir) => {
  let text = "";

  try {
    text = fs.readFileSync(path.join(dir, REASON_FILE), "utf-8");
  } catch {
    return null;
  }

  const code = text.split("\n", 1)[0]?.trim() ?? "";

  return DRIVER_REASONS.has(code) ? code : UNREPORTED;
};

/**
 * Kills a process group, if anything in it is still running. It never
 * throws: the group is gone, or the kill is refused, and either way the run
 * goes on to the next attempt.
 * @param {number | undefined} pid The group leader's pid.
 */
const killGroup = (pid) => {
  if (pid === undefined) {
    return;
  }

  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // Nothing left to kill.
  }
};

/**
 * What an attempt has running right now, so a runner stopped by a signal can
 * end it: the group a detached attempt runs in outlives the runner, and an
 * attempt directory holds the command's debug output.
 * @type {{dirs: Set<string>, groups: Set<number>}}
 */
const active = { dirs: new Set(), groups: new Set() };

/** The signals that stop a run, its attempt ended and its directory removed first. */
const STOP_SIGNALS = /** @type {const} */ (["SIGHUP", "SIGINT", "SIGTERM"]);

/**
 * Ends what's running and removes the attempt directory, then exits as the
 * signal would have: nothing an attempt started outlives the runner, and an
 * interrupted run writes no manifest.
 * @param {NodeJS.Signals} signal The signal that stopped the run.
 */
const stopRun = (signal) => {
  for (const pid of active.groups) {
    killGroup(pid);
  }

  for (const dir of active.dirs) {
    fs.rmSync(dir, { force: true, recursive: true });
  }

  console.error(`interrupted by ${signal}: no manifest written`);
  process.exit(128 + os.constants.signals[signal]);
};

/**
 * Starts the command once, in a process group of its own, and waits for it,
 * its output discarded. Once it exits, or runs past the timeout, the whole
 * group is killed.
 * @param {{command: string[], dir: string, env: NodeJS.ProcessEnv, timeoutMs: number}} options The attempt.
 * @returns {Promise<string | null>} Why it failed, or null when it exited 0 with no reason.
 */
const runCommand = async ({ command, dir, env, timeoutMs }) => {
  const [file = "", ...args] = command;

  const child = spawn(file, args, {
    cwd: dir,
    detached: true,
    env,
    stdio: "ignore",
  });

  if (child.pid !== undefined) {
    active.groups.add(child.pid);
  }

  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    killGroup(child.pid);
  }, timeoutMs);

  /** @type {unknown[]} */
  let exit = [];

  try {
    exit = await once(child, "exit");
  } catch {
    return NOT_STARTED;
  } finally {
    clearTimeout(timer);
    killGroup(child.pid);

    if (child.pid !== undefined) {
      active.groups.delete(child.pid);
    }
  }

  if (timedOut) {
    return TIMED_OUT;
  }

  return reportedReason(dir) ?? (exit[0] === 0 ? null : UNREPORTED);
};

/**
 * The attempt's Bare screenshot, when it's one: decoded and validated.
 * @param {string} dir The attempt directory.
 * @returns {{image: DecodedPng} | {problems: string[], reason: string}} The image, or why it isn't one.
 */
const readBare = (dir) => {
  let bytes;

  try {
    bytes = fs.readFileSync(path.join(dir, BARE_FILE));
  } catch {
    return { problems: [], reason: NO_SCREENSHOT };
  }

  let image;

  try {
    image = decodePng(bytes);
  } catch (error) {
    if (!(error instanceof PngError)) {
      throw error;
    }

    return {
      problems: [`doesn't decode as a PNG: ${error.message}`],
      reason: INVALID_SCREENSHOT,
    };
  }

  const problems = bareProblems(image);

  return problems.length === 0
    ? { image }
    : { problems, reason: INVALID_SCREENSHOT };
};

/**
 * Each planned pair with what the command needs besides its Scene and App
 * language. The plan holds every one of its pairs' Scenes and languages.
 * @param {Plan} plan The run plan.
 * @returns {PlannedCapture[]} The pairs, in the plan's order.
 */
const plannedCaptures = (plan) => {
  const languages = new Map(
    plan.languages.map((language) => [language.appLanguage, language])
  );

  const scenes = new Map(plan.scenes.map((scene) => [scene.id, scene]));

  return plan.captures.map((capture) => {
    const language = languages.get(capture.appLanguage);
    const scene = scenes.get(capture.scene);

    if (language === undefined || scene === undefined) {
      throw new Error(
        `${capture.scene} in ${capture.appLanguage}: not in the plan's Scenes and languages`
      );
    }

    return {
      ...capture,
      deviceLanguage: language.deviceLanguage,
      exerciseSlug: scene.exerciseSlug ?? null,
      region: language.region,
    };
  });
};

/**
 * @param {NodeJS.ProcessEnv} env The runner's environment.
 * @param {PlannedCapture} capture The pair.
 * @param {{dir: string, number: number}} attempt The attempt.
 * @returns {NodeJS.ProcessEnv} The command's environment: the runner's, its own MARKETING_* replaced.
 */
const attemptEnv = (env, capture, { dir, number }) => {
  /** @type {NodeJS.ProcessEnv} */
  const result = {};

  for (const [name, value] of Object.entries(env)) {
    if (!name.startsWith("MARKETING_")) {
      result[name] = value;
    }
  }

  result.MARKETING_APP_LANGUAGE = capture.appLanguage;
  result.MARKETING_ATTEMPT = String(number);
  result.MARKETING_ATTEMPT_DIR = dir;
  result.MARKETING_FOLDER = capture.deviceLanguage;
  result.MARKETING_REGION = capture.region;
  result.MARKETING_SCENE = capture.scene;

  if (capture.exerciseSlug !== null) {
    result.MARKETING_EXERCISE_SLUG = capture.exerciseSlug;
  }

  return result;
};

/**
 * @param {number} number The attempt.
 * @param {string} reason Why it failed.
 * @param {string[]} problems What the validator found, if anything.
 * @returns {Attempt} The failed attempt.
 */
const failedAttempt = (number, reason, problems) => {
  /** @type {Attempt} */
  const attempt = { attempt: number, outcome: "failed", reason };

  if (problems.length > 0) {
    attempt.problems = problems;
  }

  return attempt;
};

/**
 * One attempt in a directory of its own, deleted afterwards whatever
 * happened. Its Bare screenshot must pass the pair validator and have pixels
 * no pair captured before it has, which a screen left over from the previous
 * Scene or language would.
 * @param {{capture: PlannedCapture, env: NodeJS.ProcessEnv, number: number, run: RunOptions, seen: Map<string, string>}} options The attempt, and the pixel hashes captured so far.
 * @returns {Promise<{attempt: Attempt, image?: DecodedPng, pixels?: string}>} What happened, and the validated Bare screenshot with its pixel hash.
 */
const attemptCapture = async ({ capture, env, number, run, seen }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "marketing-attempt-"));
  active.dirs.add(dir);

  try {
    const failure = await runCommand({
      command: run.command,
      dir,
      env: attemptEnv(env, capture, { dir, number }),
      timeoutMs: run.timeoutMs,
    });

    if (failure !== null) {
      return { attempt: failedAttempt(number, failure, []) };
    }

    const bare = readBare(dir);

    if (!("image" in bare)) {
      return { attempt: failedAttempt(number, bare.reason, bare.problems) };
    }

    const pixels = sha256(bare.image.pixels);
    const twin = seen.get(pixels);

    if (twin !== undefined) {
      return {
        attempt: failedAttempt(number, DUPLICATE, [`same pixels as ${twin}`]),
      };
    }

    return {
      attempt: { attempt: number, outcome: "captured" },
      image: bare.image,
      pixels,
    };
  } finally {
    fs.rmSync(dir, { force: true, recursive: true });
    active.dirs.delete(dir);
  }
};

/**
 * Captures one pair: up to MAX_ATTEMPTS attempts, stopping at the first that
 * passes, whose Bare screenshot is re-encoded (dropping any metadata), framed,
 * checked against its frame and written with it to the output.
 * @param {{capture: PlannedCapture, env: NodeJS.ProcessEnv, progress: (message: string) => void, run: RunOptions, seen: Map<string, string>}} options The pair, and the pixel hashes captured so far.
 * @returns {Promise<CaptureResult>} Its result.
 */
const capturePair = async ({ capture, env, progress, run, seen }) => {
  /** @type {CaptureResult} */
  const result = {
    appLanguage: capture.appLanguage,
    attempts: [],
    bare: null,
    exerciseSlug: capture.exerciseSlug,
    folder: capture.folder,
    framed: null,
    outcome: "failed",
    region: capture.region,
    scene: capture.scene,
  };

  for (let number = 1; number <= MAX_ATTEMPTS; number += 1) {
    const label = `attempt ${number}/${MAX_ATTEMPTS}`;
    const start = performance.now();
    const elapsed = () => `${Math.round((performance.now() - start) / 1000)}s`;
    progress(`${label} started`);

    const heartbeat = setInterval(() => {
      progress(`${label} still running after ${elapsed()}`);
    }, 60_000);

    // One simulator per job. Never forward the driver's own output.
    // oxlint-disable-next-line no-await-in-loop
    const { attempt, image, pixels } = await attemptCapture({
      capture,
      env,
      number,
      run,
      seen,
    }).finally(() => clearInterval(heartbeat));

    result.attempts.push(attempt);

    if (image !== undefined && pixels !== undefined) {
      const framed = frameScreenshot(image);
      const mismatch = comparePair({ bare: image, framed });

      if (mismatch.length > 0) {
        throw new Error(
          `${capture.framed}: the frame doesn't match its Bare screenshot: ${mismatch.join("; ")}`
        );
      }

      const bareBytes = encodePng(image);
      const framedBytes = encodePng(framed);
      writeAtomically(path.join(run.out, capture.bare), bareBytes);
      writeAtomically(path.join(run.out, capture.framed), framedBytes);
      seen.set(pixels, `${capture.folder}/${capture.scene}`);
      result.bare = { path: capture.bare, sha256: sha256(bareBytes) };
      result.framed = { path: capture.framed, sha256: sha256(framedBytes) };
      result.outcome = "captured";
      progress(`${label} captured and framed in ${elapsed()}`);

      return result;
    }

    const next = number < MAX_ATTEMPTS ? "retrying" : "no retries left";
    progress(`${label} failed in ${elapsed()} (${attempt.reason}), ${next}`);
  }

  return result;
};

/**
 * Takes every pair the run wrote back out of the output.
 * @param {CaptureResult[]} captures Every pair's result.
 * @param {string} out The output directory.
 */
const removePairs = (captures, out) => {
  for (const { bare, framed } of captures) {
    for (const file of [bare, framed]) {
      if (file !== null) {
        fs.rmSync(path.join(out, file.path), { force: true });
      }
    }
  }
};

/**
 * A single language and the combined run use the same deterministic report.
 * @param {Plan} plan The selected pairs.
 * @param {CaptureResult[]} captures The results in plan order.
 * @param {Provenance} provenance The inputs and tools.
 * @param {string} [node] The capture runner's Node version.
 */
export const runManifest = (
  plan,
  captures,
  provenance,
  node = process.version
) => {
  const failed = captures.filter(({ outcome }) => outcome === "failed");

  return {
    captures,
    complete: plan.complete,
    counts: {
      attempts: captures.reduce(
        (sum, { attempts }) => sum + attempts.length,
        0
      ),
      captured: captures.length - failed.length,
      failed: failed.length,
      planned: captures.length,
    },
    failures: failed.map((result) => ({
      appLanguage: result.appLanguage,
      folder: result.folder,
      reasons: result.attempts.flatMap(({ reason }) =>
        reason === undefined ? [] : [reason]
      ),
      scene: result.scene,
    })),
    maxAttempts: MAX_ATTEMPTS,
    ok: failed.length === 0,
    provenance,
    runner: { node },
    selection: {
      languages: plan.languages.map(({ appLanguage }) => appLanguage),
      scenes: plan.scenes.map(({ id }) => id),
    },
  };
};

/**
 * Runs every planned pair through the command, one after another, and writes
 * what came out, a manifest included, to the output directory.
 * @param {{command: string[], env: NodeJS.ProcessEnv, out: string, plan: Plan, provenance: Provenance, timeoutMs: number}} options The run.
 * @returns {Promise<number>} The exit code: 0 only when every requested pair was captured.
 */
export const runCaptures = async ({
  command,
  env,
  out,
  plan,
  provenance,
  timeoutMs,
}) => {
  /** @type {RunOptions} */
  const run = { command, out, timeoutMs };
  /** @type {Map<string, string>} */
  const seen = new Map();
  /** @type {CaptureResult[]} */
  const captures = [];

  for (const signal of STOP_SIGNALS) {
    process.once(signal, stopRun);
  }

  try {
    const started = performance.now();
    const secrets = privateValues(env);
    const total = plan.captures.length;

    for (const capture of plannedCaptures(plan)) {
      const prefix = `[${capture.appLanguage} ${captures.length + 1}/${total}] ${capture.scene}`;

      const progress = (/** @type {string} */ message) => {
        const line = `${prefix} — ${message}`;

        if (env.MARKETING_PROGRESS === "1" && !holdsPrivate(line, secrets)) {
          console.error(line);
        }
      };

      // oxlint-disable-next-line no-await-in-loop
      captures.push(await capturePair({ capture, env, progress, run, seen }));
      const seconds = (performance.now() - started) / 1000;
      const remaining = (seconds / captures.length) * (total - captures.length);
      progress(
        `${captures.length}/${total} processed in ${Math.round(seconds)}s, ~${Math.ceil(remaining / 60)} min left`
      );
    }
  } finally {
    for (const signal of STOP_SIGNALS) {
      process.off(signal, stopRun);
    }
  }

  const manifest = runManifest(plan, captures, provenance);
  const text = `${JSON.stringify(manifest, null, 2)}\n`;

  if (holdsPrivate(text, privateValues(env))) {
    // Nothing the run decides holds one, so this is a bug: leave no result
    // that could pass for a good one.
    removePairs(captures, out);
    console.error(
      "refusing to write the manifest: it would hold the value of a private SCREENSHOTS_* variable"
    );

    return 1;
  }

  writeAtomically(path.join(out, MANIFEST), new TextEncoder().encode(text));

  for (const failure of manifest.failures) {
    console.error(
      `${failure.scene} in ${failure.appLanguage} (${failure.folder}): failed: ${failure.reasons.join(", ")}`
    );
  }

  console.log(text.trimEnd());

  return manifest.ok ? 0 : 1;
};
