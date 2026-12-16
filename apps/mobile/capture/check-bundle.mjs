/// <reference types="node" />

/**
 * Checks that the capture build's modules (ADR 0031) are in the capture
 * bundle and nowhere else: `pnpm --filter @fitme/mobile capture:check-bundle`.
 *
 * It exports the iOS bundle twice, as every other build makes it and with
 * `FITME_CAPTURE=1`, and reads the modules each holds from its source map:
 *
 * - the production bundle holds the inert seam (`lib/capture.tsx`), the real
 *   Clerk, RevenueCat and PostHog SDKs, and no module of `capture/` or
 *   `test-utils/`, nor any text of the capture controls, so no launch
 *   argument, link or setting can reach them;
 * - the capture bundle (the positive control, so a check that matches
 *   nothing can't pass) holds the capture runtime and the fakes in their
 *   place, and none of those SDKs, the seam, or the Node-only fake Public API.
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";

const APP_DIR = path.join(import.meta.dirname, "..");
const WORKSPACE_ROOT = path.join(APP_DIR, "..", "..");
const OUT = path.join(APP_DIR, "node_modules", ".cache", "capture", "bundles");

/** Text only the capture controls hold: the paths they read the server on. */
const CAPTURE_TEXT = ["/capture/startup", "/capture/report"];

/**
 * The environment to export with: this one, but with no key of the app's and
 * no `.env` file, and the switch only where asked.
 *
 * @param {boolean} capture Whether to make the capture bundle.
 * @returns {NodeJS.ProcessEnv} The export's environment.
 */
const exportEnv = (capture) => {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !(name.startsWith("EXPO_PUBLIC_") || name === "FITME_CAPTURE")
    )
  );

  env.EXPO_NO_DOTENV = "1";

  if (capture) {
    env.FITME_CAPTURE = "1";
  }

  return env;
};

/**
 * Every file under `directory`, recursively.
 *
 * @param {string} directory Where to look.
 * @returns {string[]} The files' paths.
 */
const filesUnder = (directory) =>
  readdirSync(directory, { recursive: true, withFileTypes: true }).flatMap(
    (entry) => (entry.isFile() ? [path.join(entry.parentPath, entry.name)] : [])
  );

/**
 * The module paths a source map names.
 *
 * @param {string} file The source map's path.
 * @returns {string[]} Its `sources`; a file that isn't a source map throws.
 */
const sourcesOf = (file) => {
  /** @type {unknown} */
  let map;

  try {
    map = JSON.parse(readFileSync(file, "utf-8"));
  } catch (error) {
    throw new Error(`${file} isn't a JSON source map`, { cause: error });
  }

  const sources =
    map instanceof Object && "sources" in map ? map.sources : undefined;

  if (!Array.isArray(sources)) {
    throw new TypeError(`${file} names no sources`);
  }

  return sources.map(String);
};

/**
 * Exports the iOS bundle and reads back its modules and bytes.
 *
 * @param {"capture" | "production"} kind Which bundle.
 * @returns {{ bundle: string, modules: string[] }} Its bytes (as latin1, to
 *   search for text) and its modules' paths, relative to the app.
 */
const exportBundle = (kind) => {
  const directory = path.join(OUT, kind);
  rmSync(directory, { force: true, recursive: true });

  console.log(`capture: exporting the ${kind} bundle`);

  const result = spawnSync(
    "pnpm",
    [
      "exec",
      "expo",
      "export",
      "--platform",
      "ios",
      "--output-dir",
      directory,
      "--source-maps",
      "--clear",
    ],
    { cwd: APP_DIR, env: exportEnv(kind === "capture"), stdio: "inherit" }
  );

  if (result.status !== 0) {
    throw new Error(`The ${kind} export failed`);
  }

  const files = filesUnder(path.join(directory, "_expo", "static", "js"));
  const maps = files.filter((file) => file.endsWith(".map"));
  const bundles = files.filter((file) => !file.endsWith(".map"));

  if (maps.length === 0 || bundles.length === 0) {
    throw new Error(`The ${kind} export has no bundle or no source map`);
  }

  const modules = maps.flatMap((file) =>
    sourcesOf(file).map((source) =>
      // Expo's source maps name each module from the workspace root, as
      // `/apps/mobile/lib/capture.tsx` or `/node_modules/…`.
      path.relative(APP_DIR, path.join(WORKSPACE_ROOT, source))
    )
  );

  return {
    bundle: bundles.map((file) => readFileSync(file, "latin1")).join("\n"),
    modules,
  };
};

/** @param {string[]} modules @param {string} prefix */
const holds = (modules, prefix) =>
  modules.some((module) => module.startsWith(prefix));

/**
 * What's wrong with the two bundles.
 *
 * @param {{ capture: { bundle: string, modules: string[] }, production: { bundle: string, modules: string[] } }} bundles The two exports.
 * @returns {string[]} Every problem, empty when both are as they must be.
 */
const bundleProblems = ({ capture, production }) => {
  /** @type {string[]} */
  const problems = [];

  const expect = (/** @type {boolean} */ ok, /** @type {string} */ problem) => {
    if (!ok) {
      problems.push(problem);
    }
  };

  // The production bundle: nothing of the capture build.
  for (const prefix of ["capture/", "test-utils/"]) {
    const found = production.modules.filter((module) =>
      module.startsWith(prefix)
    );

    expect(found.length === 0, `production holds ${found.join(", ")}`);
  }

  for (const text of CAPTURE_TEXT) {
    expect(!production.bundle.includes(text), `production holds "${text}"`);
  }

  expect(
    production.modules.includes("lib/capture.tsx"),
    "production lacks the inert seam lib/capture.tsx"
  );

  for (const sdk of [
    "../../node_modules/@clerk/expo/",
    "../../node_modules/react-native-purchases/",
    "../../node_modules/posthog-react-native/",
  ]) {
    expect(holds(production.modules, sdk), `production lacks ${sdk}`);
    expect(!holds(capture.modules, sdk), `capture holds ${sdk}`);
  }

  // The capture bundle: the capture modules in their place.
  for (const file of [
    "capture/app/runtime.tsx",
    "capture/app/clerk.ts",
    "capture/app/image-view.tsx",
    "capture/app/purchases.ts",
    "test-utils/fake-clerk.ts",
    "test-utils/fake-revenuecat.ts",
  ]) {
    expect(capture.modules.includes(file), `capture lacks ${file}`);
  }

  for (const text of CAPTURE_TEXT) {
    expect(capture.bundle.includes(text), `capture lacks "${text}"`);
  }

  for (const file of ["lib/capture.tsx", "test-utils/fake-public-api.ts"]) {
    expect(!capture.modules.includes(file), `capture holds ${file}`);
  }

  return problems;
};

const problems = bundleProblems({
  capture: exportBundle("capture"),
  production: exportBundle("production"),
});

for (const problem of problems) {
  console.error(`capture: ✗ ${problem}`);
}

if (problems.length > 0) {
  process.exitCode = 1;
} else {
  console.log(
    "capture: ✓ the capture modules are in the capture bundle and nowhere else"
  );
}
