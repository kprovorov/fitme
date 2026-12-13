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
//   3) and MARKETING_ATTEMPT_DIR, a new empty directory no other attempt sees.
// - It writes the Bare screenshot to bare.png in that directory and exits 0.
// - When it fails it exits non-zero and may write one reason code, alone on
//   the first line of a file named `reason` there (DRIVER_REASONS).
// - Nothing else it prints or writes is read: its output is discarded and its
//   directory deleted, so no debug output, credential or private file reaches
//   the manifest or the run's output.
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { frameScreenshot } from "./marketing-frame.mjs";
import { decodePng, encodePng, PngError } from "./png-pixels.mjs";

/**
 * @typedef {import("./png-pixels.mjs").DecodedPng} DecodedPng
 * @typedef {{appLanguage: string, bare: string, folder: string, framed: string, scene: string}} Capture
 * @typedef {{deviceLanguage: string, region: string}} DeviceSettings
 * @typedef {{exerciseSlug?: string, id: string}} SceneRef
 * @typedef {Capture & DeviceSettings & {exerciseSlug?: string}} PlannedCapture
 * @typedef {{captures: Capture[], complete: boolean, languages: ({appLanguage: string} & DeviceSettings)[], scenes: SceneRef[]}} RunPlan
 * @typedef {{attempt: number, outcome: "captured" | "failed", problems?: string[], reason?: string}} Attempt
 * @typedef {{path: string, sha256: string}} OutputFile
 * @typedef {{appLanguage: string, attempts: Attempt[], bare: OutputFile | null, folder: string, framed: OutputFile | null, outcome: "captured" | "failed", problems: string[], region: string, scene: string}} CaptureResult
 * @typedef {{device: string, fixtures: string, media: string, sourceCommit: string, tools: Record<string, string>}} Provenance
 * @typedef {{bareProblems: (image: DecodedPng) => string[], writeAtomically: (file: string, bytes: Uint8Array) => void}} PairTools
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
 * @param {Uint8Array} bytes Bytes.
 * @returns {string} Their sha256, hex.
 */
const sha256 = (bytes) =>
  crypto.createHash("sha256").update(bytes).digest("hex");

/**
 * The values the run must never write out: every SCREENSHOTS_* variable's.
 * @param {NodeJS.ProcessEnv} env The runner's environment.
 * @returns {string[]} The private values.
 */
const privateValues = (env) =>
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
const holdsPrivate = (text, values) =>
  values.some((value) => text.includes(value));

/**
 * @param {unknown} value Parsed JSON value.
 * @returns {string | undefined} The text, when it's text.
 */
const textOf = (value) => (String(value) === value ? String(value) : undefined);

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
 * @param {unknown} value Parsed JSON.
 * @returns {value is Record<string, unknown>} Whether it's a plain object.
 */
const isObject = (value) => value instanceof Object && !Array.isArray(value);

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
 * Starts the command once and waits for it, its output discarded.
 * @param {{command: string[], dir: string, env: NodeJS.ProcessEnv, timeoutMs: number}} options The attempt.
 * @returns {string | null} Why it failed, or null when it exited 0 with no reason.
 */
const runCommand = ({ command, dir, env, timeoutMs }) => {
  const [file = "", ...args] = command;

  const result = spawnSync(file, args, {
    cwd: dir,
    env,
    killSignal: "SIGKILL",
    stdio: "ignore",
    timeout: timeoutMs,
  });

  if (result.error?.code === "ETIMEDOUT") {
    return TIMED_OUT;
  }

  if (result.error !== undefined) {
    return NOT_STARTED;
  }

  const reason = reportedReason(dir);

  if (reason !== null) {
    return reason;
  }

  return result.status === 0 ? null : UNREPORTED;
};

/**
 * The attempt's Bare screenshot, when it's one: decoded and validated.
 * @param {string} dir The attempt directory.
 * @param {PairTools} tools The pair validator.
 * @returns {{image: DecodedPng} | {problems: string[], reason: string}} The image, or why it isn't one.
 */
const readBare = (dir, tools) => {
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

  const problems = tools.bareProblems(image);

  return problems.length === 0
    ? { image }
    : { problems, reason: INVALID_SCREENSHOT };
};

/**
 * @param {RunPlan} plan The run plan.
 * @param {Capture} capture A planned pair.
 * @returns {DeviceSettings & {exerciseSlug?: string}} What the command needs besides the Scene id.
 */
const captureSettings = (plan, capture) => {
  const language = plan.languages.find(
    ({ appLanguage }) => appLanguage === capture.appLanguage
  );

  const scene = plan.scenes.find(({ id }) => id === capture.scene);

  return {
    deviceLanguage: language?.deviceLanguage ?? capture.folder,
    exerciseSlug: scene?.exerciseSlug,
    region: language?.region ?? "",
  };
};

/**
 * @param {NodeJS.ProcessEnv} env The runner's environment.
 * @param {Record<string, string | undefined>} values The attempt's variables.
 * @returns {NodeJS.ProcessEnv} The command's environment.
 */
const attemptEnv = (env, values) => {
  /** @type {NodeJS.ProcessEnv} */
  const result = {};

  for (const [name, value] of Object.entries(env)) {
    if (!name.startsWith("MARKETING_")) {
      result[name] = value;
    }
  }

  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined) {
      result[name] = value;
    }
  }

  return result;
};

/**
 * One attempt in a directory of its own, deleted afterwards whatever happened.
 * @param {{capture: PlannedCapture, env: NodeJS.ProcessEnv, number: number, run: RunOptions}} options The attempt.
 * @returns {{attempt: Attempt, image?: DecodedPng}} What happened, and the validated Bare screenshot.
 */
const attemptCapture = ({ capture, env, number, run }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "marketing-attempt-"));

  try {
    const failure = runCommand({
      command: run.command,
      dir,
      env: attemptEnv(env, {
        MARKETING_APP_LANGUAGE: capture.appLanguage,
        MARKETING_ATTEMPT: String(number),
        MARKETING_ATTEMPT_DIR: dir,
        MARKETING_EXERCISE_SLUG: capture.exerciseSlug,
        MARKETING_FOLDER: capture.deviceLanguage,
        MARKETING_REGION: capture.region,
        MARKETING_SCENE: capture.scene,
      }),
      timeoutMs: run.timeoutMs,
    });

    if (failure !== null) {
      return {
        attempt: { attempt: number, outcome: "failed", reason: failure },
      };
    }

    const bare = readBare(dir, run.tools);

    if (!("image" in bare)) {
      /** @type {Attempt} */
      const attempt = {
        attempt: number,
        outcome: "failed",
        reason: bare.reason,
      };

      if (bare.problems.length > 0) {
        attempt.problems = bare.problems;
      }

      return { attempt };
    }

    return {
      attempt: { attempt: number, outcome: "captured" },
      image: bare.image,
    };
  } finally {
    fs.rmSync(dir, { force: true, recursive: true });
  }
};

/**
 * @typedef {{command: string[], out: string, timeoutMs: number, tools: PairTools}} RunOptions
 */

/**
 * Captures one pair: up to MAX_ATTEMPTS attempts, stopping at the first that
 * passes, whose Bare and Framed screenshots go to the output.
 * @param {{capture: PlannedCapture, env: NodeJS.ProcessEnv, run: RunOptions}} options The pair.
 * @returns {{pixels: string | null, result: CaptureResult}} Its result, and its Bare pixels' hash.
 */
const capturePair = ({ capture, env, run }) => {
  /** @type {CaptureResult} */
  const result = {
    appLanguage: capture.appLanguage,
    attempts: [],
    bare: null,
    folder: capture.folder,
    framed: null,
    outcome: "failed",
    problems: [],
    region: capture.region,
    scene: capture.scene,
  };

  for (let number = 1; number <= MAX_ATTEMPTS; number += 1) {
    const { attempt, image } = attemptCapture({ capture, env, number, run });
    result.attempts.push(attempt);

    if (image !== undefined) {
      const bareBytes = encodePng(image);
      const framedBytes = encodePng(frameScreenshot(image));
      run.tools.writeAtomically(path.join(run.out, capture.bare), bareBytes);
      run.tools.writeAtomically(
        path.join(run.out, capture.framed),
        framedBytes
      );
      result.bare = { path: capture.bare, sha256: sha256(bareBytes) };
      result.framed = { path: capture.framed, sha256: sha256(framedBytes) };
      result.outcome = "captured";

      return { pixels: sha256(image.pixels), result };
    }
  }

  return { pixels: null, result };
};

/**
 * Fails every pair whose Bare screenshot has another pair's pixels, taking
 * both files out of the output: each pair is its own Scene in its own App
 * language.
 * @param {{pixels: string | null, result: CaptureResult}[]} pairs Every pair.
 * @param {string} out The output directory.
 */
const failDuplicates = (pairs, out) => {
  const captured = pairs.filter(({ pixels }) => pixels !== null);

  for (const { pixels, result } of captured) {
    const others = captured
      .filter((other) => other.pixels === pixels && other.result !== result)
      .map((other) => other.result.bare?.path ?? "");

    if (others.length > 0) {
      result.problems.push(`same pixels as ${others.join(", ")}`);
    }
  }

  for (const { result } of captured) {
    if (result.problems.length > 0) {
      for (const file of [result.bare, result.framed]) {
        if (file !== null) {
          fs.rmSync(path.join(out, file.path), { force: true });
        }
      }

      result.bare = null;
      result.framed = null;
      result.outcome = "failed";
    }
  }
};

/**
 * @param {CaptureResult} result A pair's result.
 * @returns {string[]} Why it failed: each attempt's reason, then the run's.
 */
const reasonsOf = (result) => [
  ...result.attempts.flatMap(({ reason }) =>
    reason === undefined ? [] : [reason]
  ),
  ...(result.problems.length > 0 ? [DUPLICATE] : []),
];

/**
 * Runs every planned pair through the command and writes what came out, a
 * manifest included, to the output directory.
 * @param {{command: string[], env: NodeJS.ProcessEnv, out: string, plan: RunPlan, provenance: Provenance, timeoutMs: number, tools: PairTools}} options The run.
 * @returns {number} The exit code: 0 only when every requested pair was captured.
 */
export const runCaptures = ({
  command,
  env,
  out,
  plan,
  provenance,
  timeoutMs,
  tools,
}) => {
  /** @type {RunOptions} */
  const run = { command, out, timeoutMs, tools };

  const pairs = plan.captures.map((capture) =>
    capturePair({
      capture: { ...capture, ...captureSettings(plan, capture) },
      env,
      run,
    })
  );

  failDuplicates(pairs, out);
  const captures = pairs.map(({ result }) => result);
  const failed = captures.filter(({ outcome }) => outcome === "failed");

  const manifest = {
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
      reasons: reasonsOf(result),
      scene: result.scene,
    })),
    maxAttempts: MAX_ATTEMPTS,
    ok: failed.length === 0,
    provenance,
    runner: { node: process.version },
    selection: {
      languages: plan.languages.map(({ appLanguage }) => appLanguage),
      scenes: plan.scenes.map(({ id }) => id),
    },
  };

  const text = `${JSON.stringify(manifest, null, 2)}\n`;

  if (holdsPrivate(text, privateValues(env))) {
    console.error(
      "refusing to write the manifest: it would hold the value of a private SCREENSHOTS_* variable"
    );

    return 1;
  }

  tools.writeAtomically(
    path.join(out, MANIFEST),
    new TextEncoder().encode(text)
  );

  for (const failure of manifest.failures) {
    console.error(
      `${failure.scene} in ${failure.appLanguage} (${failure.folder}): failed: ${failure.reasons.join(", ")}`
    );
  }

  console.log(text.trimEnd());

  return manifest.ok ? 0 : 1;
};
