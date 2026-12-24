/// <reference types="node" />
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

import { decodePng } from "./png-pixels.mjs";

// The run command, as the workflow runs it, with a controlled one-attempt
// command in place of the Maestro driver: each test scripts what every
// attempt does, then reads what the run left in a temporary output directory.

const SCRIPT = fileURLToPath(
  new URL("marketing-screenshots.mjs", import.meta.url)
);

const BARE = [1206, 2622];

const SCENES = [
  "bench-press",
  "plan-detail",
  "arnold-plan-proposal",
  "arnold-warmup",
  "library",
  "exercise-barbell-bent-over-row",
  "exercise-cable-bar-curl",
  "exercise-kettlebell-single-arm-row",
  "exercise-machine-pulldown",
  "workout-tab",
];

// App language, folder and region, in Fitme's App language order.
const LANGUAGES = [
  ["en", "en-US", "US"],
  ["uk", "uk-UA", "UA"],
  ["es", "es-ES", "ES"],
  ["ca", "ca-ES", "ES"],
  ["fr", "fr-FR", "FR"],
  ["de", "de-DE", "DE"],
  ["it", "it-IT", "IT"],
  ["pt-BR", "pt-BR", "BR"],
  ["pt-PT", "pt-PT", "PT"],
  ["pl", "pl-PL", "PL"],
  ["zh-Hans", "zh-Hans-CN", "CN"],
  ["zh-Hant", "zh-Hant-TW", "TW"],
  ["ja", "ja-JP", "JP"],
  ["ko", "ko-KR", "KR"],
  ["nl", "nl-NL", "NL"],
];

// Two Scenes, one showing an Exercise, in two App languages: four pairs.
const FILTERS = [
  "--scenes",
  "library,exercise-cable-bar-curl",
  "--languages",
  "en,uk",
];

const PAIRS = [
  ["en-US", "library"],
  ["en-US", "exercise-cable-bar-curl"],
  ["uk-UA", "library"],
  ["uk-UA", "exercise-cable-bar-curl"],
];

// What the run must never let out, set as the trusted runner sets them.
const EMAIL = "athlete.private@example.com";

// Not a real credential: what a leak would look like, built so no scanner
// mistakes the test for one.
const TOKEN = ["library", "access", "0000", "screenshots"].join("-");

const PROVENANCE = {
  device: "iPhone 18 Pro (iOS 27.2)",
  fixtures: "athlete-2026.12.13",
  media: "fitme-library 0123456789abcdef",
  sourceCommit: "5a911a50d3c0b2e9f1a4c7b8e6d5f4a3b2c1d0e9",
  tools: { maestro: "2.1.0", node: "26.1.0", xcode: "27.0" },
};

// The one-attempt command: what each attempt does comes from the script
// file, by folder, Scene and attempt number ("ok" unless it says otherwise).
// Every attempt also prints the private values and leaves a debug file
// behind, as a careless driver might.
const FAKE = `
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [scriptFile] = process.argv.slice(2);
const script = JSON.parse(fs.readFileSync(scriptFile, "utf-8"));
const env = process.env;
const dir = env.MARKETING_ATTEMPT_DIR;
const attempt = Number(env.MARKETING_ATTEMPT);
const key = env.MARKETING_FOLDER + "/" + env.MARKETING_SCENE;

fs.appendFileSync(script.log, JSON.stringify({
  appLanguage: env.MARKETING_APP_LANGUAGE,
  attempt,
  cwd: process.cwd(),
  dir,
  email: env.SCREENSHOTS_USER_EMAIL,
  empty: fs.readdirSync(dir).length === 0,
  exerciseSlug: env.MARKETING_EXERCISE_SLUG ?? null,
  folder: env.MARKETING_FOLDER,
  region: env.MARKETING_REGION,
  scene: env.MARKETING_SCENE,
}) + "\\n");

console.log("debug: signed in as " + env.SCREENSHOTS_USER_EMAIL);
console.error("debug: token " + env.SCREENSHOTS_LIBRARY_TOKEN);
fs.writeFileSync(path.join(dir, "maestro.log"), env.SCREENSHOTS_USER_EMAIL + " " + env.SCREENSHOTS_LIBRARY_TOKEN);

const step = (script.steps[key] ?? [])[attempt - 1] ?? "ok";
const bare = path.join(dir, "bare.png");
const pool = (name) => path.join(script.pool, name + ".png");

if (step === "ok") {
  fs.copyFileSync(pool(key.replace("/", "__")), bare);
} else if (step === "hang" || step === "orphan") {
  // Starts a helper in the attempt's process group, as Maestro starts its
  // tools.
  const helper = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60_000)"], { stdio: "ignore" });
  fs.appendFileSync(script.pids, helper.pid + "\\n");

  if (step === "hang") {
    setTimeout(() => {}, 60_000);
  } else {
    // Exits with its screenshot, leaving the helper running.
    helper.unref();
    fs.copyFileSync(pool(key.replace("/", "__")), bare);
  }
} else if (step === "no-png") {
  // Exits 0 with nothing written.
} else if (step === "not-png") {
  fs.writeFileSync(bare, "not a PNG");
} else if (step.startsWith("pool:")) {
  fs.copyFileSync(pool(step.slice(5)), bare);
} else {
  // A failure with a reason: the screenshot it took anyway never counts.
  fs.copyFileSync(pool(key.replace("/", "__")), bare);
  fs.writeFileSync(path.join(dir, "reason"), step + "\\n" + env.SCREENSHOTS_USER_EMAIL);
  process.exitCode = 3;
}
`;

/** @type {string[]} */
const tempDirs = [];

after(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { force: true, recursive: true });
  }
});

/** @param {string} [prefix] Name prefix. */
const tempDir = (prefix = "marketing-run-") => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);

  return dir;
};

/** Shared by every test: the fake command and the screenshots it hands out. */
let fake = "";
let pool = "";
let provenanceFile = "";

/**
 * @param {string} type Chunk type.
 * @param {Buffer} data Chunk data.
 * @returns {Buffer} The PNG chunk.
 */
const pngChunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const sizes = Buffer.alloc(8);
  sizes.writeUInt32BE(data.length, 0);
  sizes.writeUInt32BE(zlib.crc32(body), 4);

  return Buffer.concat([sizes.subarray(0, 4), body, sizes.subarray(4)]);
};

/**
 * A uniform RGB screen in a colour no other seed has, encoded with Node's own
 * zlib so 150 of them take no time.
 * @param {number} seed Which screen.
 * @param {[number, number]} [size] Width and height.
 */
const screen = (seed, [width, height] = [BARE[0], BARE[1]]) => {
  const row = Buffer.alloc(width * 3 + 1);
  row.fill(Buffer.from([seed % 256, Math.floor(seed / 256), 77]), 1);
  const rows = Buffer.alloc(row.length * height);
  rows.fill(row);

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", zlib.deflateSync(rows, { level: 1 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
};

/**
 * Puts a Bare screenshot in the pool under a name.
 * @param {string} name Pool name.
 * @param {Uint8Array} bytes The PNG.
 */
const addToPool = (name, bytes) => {
  fs.writeFileSync(path.join(pool, `${name}.png`), bytes);
};

/**
 * Gives each folder and Scene a screenshot of its own.
 * @param {[string, string][]} pairs Folder and Scene.
 */
const fillPool = (pairs) => {
  for (const [index, [folder, scene]] of pairs.entries()) {
    const name = `${folder}__${scene}`;

    if (!fs.existsSync(path.join(pool, `${name}.png`))) {
      addToPool(name, screen(index + 1));
    }
  }
};

before(() => {
  const dir = tempDir("marketing-run-fake-");
  fake = path.join(dir, "fake-attempt.mjs");
  fs.writeFileSync(fake, FAKE);
  pool = path.join(dir, "pool");
  fs.mkdirSync(pool);
  provenanceFile = path.join(dir, "provenance.json");
  fs.writeFileSync(provenanceFile, JSON.stringify(PROVENANCE));
  fillPool(
    LANGUAGES.flatMap(([, folder]) =>
      SCENES.map((scene) => /** @type {[string, string]} */ ([folder, scene]))
    )
  );
});

const ENV = {
  PATH: process.env.PATH ?? "",
  SCREENSHOTS_LIBRARY_TOKEN: TOKEN,
  SCREENSHOTS_USER_EMAIL: EMAIL,
};

/**
 * Runs the public command from a scratch directory.
 * @param {string[]} args Command arguments.
 * @param {Record<string, string>} [env] Its environment.
 */
const runScript = (args, env = ENV) =>
  spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: tempDir(),
    encoding: "utf-8",
    env,
    maxBuffer: 64 * 1024 * 1024,
  });

/**
 * A capture run with scripted attempts.
 * @param {{args?: string[], command?: string[], env?: Record<string, string>, filters?: string[], out?: string, provenance?: string, steps?: Record<string, string[]>}} [options] The run.
 */
const capture = ({
  args = [],
  command,
  env,
  filters = FILTERS,
  out = path.join(tempDir(), "out"),
  provenance = provenanceFile,
  steps = {},
} = {}) => {
  const dir = tempDir();
  const log = path.join(dir, "attempts.jsonl");
  const pids = path.join(dir, "pids");
  const scriptFile = path.join(dir, "script.json");
  fs.writeFileSync(scriptFile, JSON.stringify({ log, pids, pool, steps }));

  const result = runScript(
    [
      "run",
      ...filters,
      "--out",
      out,
      "--provenance",
      provenance,
      ...args,
      "--",
      ...(command ?? [process.execPath, fake, scriptFile]),
    ],
    env
  );

  const attempts = fs.existsSync(log)
    ? fs
        .readFileSync(log, "utf-8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
    : [];

  const manifestFile = path.join(out, "manifest.json");

  const manifest = fs.existsSync(manifestFile)
    ? JSON.parse(fs.readFileSync(manifestFile, "utf-8"))
    : null;

  return {
    ...result,
    attempts,
    manifest,
    out,
    pids: fs.existsSync(pids)
      ? fs.readFileSync(pids, "utf-8").trim().split("\n").map(Number)
      : [],
  };
};

/**
 * @param {string} root A directory.
 * @returns {string[]} Every file under it, relative and sorted.
 */
const filesUnder = (root) =>
  fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(root, path.join(entry.parentPath, entry.name))
    )
    .toSorted();

/**
 * @param {string} folder Source folder.
 * @param {string} scene Scene id.
 */
const pairFiles = (folder, scene) => [
  `marketing/screenshots/framed/${folder}/${scene}.png`,
  `marketing/screenshots/iphone/${folder}/${scene}.png`,
];

/**
 * @param {any} manifest The run's manifest.
 * @param {string} folder Source folder.
 * @param {string} scene Scene id.
 */
const captureOf = (manifest, folder, scene) =>
  manifest.captures.find(
    (/** @type {any} */ entry) =>
      entry.folder === folder && entry.scene === scene
  );

/**
 * Asserts nothing the run printed or wrote holds a private value or the
 * command's own output.
 * @param {{out: string, stderr: string, stdout: string}} run The run.
 */
const assertSanitized = ({ out, stderr, stdout }) => {
  for (const secret of [EMAIL, TOKEN, "debug:", "maestro.log"]) {
    assert.ok(!stdout.includes(secret), `stdout holds ${secret}`);
    assert.ok(!stderr.includes(secret), `stderr holds ${secret}`);

    for (const file of filesUnder(out)) {
      const bytes = fs.readFileSync(path.join(out, file));
      assert.ok(!bytes.includes(secret), `${file} holds ${secret}`);
    }
  }
};

/**
 * Asserts no process with these pids is running any more.
 * @param {number[]} pids The pids.
 */
const assertGone = (pids) => {
  for (const pid of pids) {
    assert.throws(() => process.kill(pid, 0), { code: "ESRCH" }, `${pid} runs`);
  }
};

/**
 * Stops a run with a signal while its only attempt hangs, then checks it left
 * nothing behind.
 * @param {"SIGINT" | "SIGTERM"} signal The signal.
 */
const interruptRun = async (signal) => {
  const dir = tempDir();
  const log = path.join(dir, "attempts.jsonl");
  const pids = path.join(dir, "pids");
  const out = path.join(tempDir(), "out");
  const scriptFile = path.join(dir, "script.json");
  fs.writeFileSync(
    scriptFile,
    JSON.stringify({
      log,
      pids,
      pool,
      steps: { "en-US/library": ["hang"] },
    })
  );

  const runner = spawn(
    process.execPath,
    [
      SCRIPT,
      "run",
      "--scenes",
      "library",
      "--languages",
      "en",
      "--out",
      out,
      "--provenance",
      provenanceFile,
      "--",
      process.execPath,
      fake,
      scriptFile,
    ],
    {
      cwd: tempDir(),
      env: { ...ENV, MARKETING_PROGRESS: "1" },
      stdio: ["ignore", "ignore", "pipe"],
    }
  );

  let stderr = "";
  runner.stderr.on("data", (chunk) => {
    stderr += String(chunk);
  });
  const exited = once(runner, "exit");

  // Waits until the attempt is running, its helper started.
  while (!fs.existsSync(pids)) {
    // oxlint-disable-next-line no-await-in-loop
    await delay(50);
  }

  const live = stderr;
  runner.kill(signal);
  const [code] = await exited;

  assert.match(live, /\[en 1\/1\] library — attempt 1\/3 started/u);
  assert.equal(code, 128 + os.constants.signals[signal], stderr);
  assert.ok(stderr.includes(`interrupted by ${signal}`), stderr);

  const [attempt] = fs
    .readFileSync(log, "utf-8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));

  const helpers = fs.readFileSync(pids, "utf-8").trim().split("\n").map(Number);

  // The attempt and what it started are gone, its directory with them,
  // and no manifest passes for a finished run.
  assertGone(helpers);
  assert.equal(fs.existsSync(attempt.dir), false);
  assert.equal(fs.existsSync(path.join(out, "manifest.json")), false);
};

/**
 * @param {string} out The run's output.
 * @param {string} file A file in it.
 */
const sha256Of = (out, file) =>
  crypto
    .createHash("sha256")
    .update(fs.readFileSync(path.join(out, file)))
    .digest("hex");

void describe("run", () => {
  void test("captures every pair once, frames it and writes a manifest", () => {
    const run = capture();

    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stderr, "");

    assert.deepEqual(
      filesUnder(run.out),
      [
        "manifest.json",
        ...PAIRS.flatMap(([folder, scene]) => pairFiles(folder, scene)),
      ].toSorted()
    );

    const { manifest } = run;
    assert.deepEqual(JSON.parse(run.stdout), manifest);
    assert.equal(manifest.ok, true);
    assert.equal(manifest.complete, false);
    assert.equal(manifest.maxAttempts, 3);
    assert.deepEqual(manifest.provenance, PROVENANCE);
    assert.deepEqual(manifest.runner, { node: process.version });
    assert.deepEqual(manifest.selection, {
      languages: ["en", "uk"],
      scenes: ["library", "exercise-cable-bar-curl"],
    });
    assert.deepEqual(manifest.failures, []);
    assert.deepEqual(manifest.counts, {
      attempts: 4,
      captured: 4,
      failed: 0,
      planned: 4,
    });

    for (const [folder, scene] of PAIRS) {
      const entry = captureOf(manifest, folder, scene);
      const [framed, bare] = pairFiles(folder, scene);
      assert.equal(entry.outcome, "captured");
      assert.deepEqual(entry.attempts, [{ attempt: 1, outcome: "captured" }]);
      assert.deepEqual(entry.bare, {
        path: bare,
        sha256: sha256Of(run.out, bare),
      });
      assert.deepEqual(entry.framed, {
        path: framed,
        sha256: sha256Of(run.out, framed),
      });
      assert.equal(
        entry.exerciseSlug,
        scene === "library" ? null : "cable-bar-curl"
      );

      // The Bare screenshot is the command's own pixels.
      assert.deepEqual(
        decodePng(fs.readFileSync(path.join(run.out, bare))).pixels,
        decodePng(fs.readFileSync(path.join(pool, `${folder}__${scene}.png`)))
          .pixels
      );
    }

    // Each attempt got its pair's settings, in the plan's order.
    assert.deepEqual(
      run.attempts.map(
        ({ appLanguage, exerciseSlug, folder, region, scene }) => [
          appLanguage,
          folder,
          region,
          scene,
          exerciseSlug,
        ]
      ),
      [
        ["en", "en-US", "US", "library", null],
        ["en", "en-US", "US", "exercise-cable-bar-curl", "cable-bar-curl"],
        ["uk", "uk-UA", "UA", "library", null],
        ["uk", "uk-UA", "UA", "exercise-cable-bar-curl", "cable-bar-curl"],
      ]
    );

    // The command still gets the private values it needs.
    assert.ok(run.attempts.every(({ email }) => email === EMAIL));
    assertSanitized(run);

    // The output passes the pair validator as it is.
    const check = runScript(["check", ...FILTERS, "--root", run.out]);
    assert.equal(check.status, 0, check.stderr);
  });

  void test("retries a failed pair with fresh state and never a captured one", () => {
    const run = capture({
      steps: {
        "en-US/library": ["clipped"],
        "uk-UA/exercise-cable-bar-curl": ["no-png", "not-png"],
      },
    });

    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.manifest.ok, true);
    assert.equal(run.manifest.counts.attempts, 7);

    assert.deepEqual(captureOf(run.manifest, "en-US", "library").attempts, [
      { attempt: 1, outcome: "failed", reason: "clipped" },
      { attempt: 2, outcome: "captured" },
    ]);

    assert.deepEqual(
      captureOf(run.manifest, "uk-UA", "exercise-cable-bar-curl").attempts,
      [
        { attempt: 1, outcome: "failed", reason: "no-screenshot" },
        {
          attempt: 2,
          outcome: "failed",
          problems: ["doesn't decode as a PNG: no PNG signature"],
          reason: "invalid-screenshot",
        },
        { attempt: 3, outcome: "captured" },
      ]
    );

    // Retries follow their failure at once; a captured pair runs once.
    assert.deepEqual(
      run.attempts.map(
        ({ attempt, folder, scene }) => `${folder}/${scene}#${attempt}`
      ),
      [
        "en-US/library#1",
        "en-US/library#2",
        "en-US/exercise-cable-bar-curl#1",
        "uk-UA/library#1",
        "uk-UA/exercise-cable-bar-curl#1",
        "uk-UA/exercise-cable-bar-curl#2",
        "uk-UA/exercise-cable-bar-curl#3",
      ]
    );

    // Every attempt starts in a new, empty directory of its own, outside the
    // output, which is gone once it ends.
    const dirs = run.attempts.map(({ dir }) => dir);
    assert.equal(new Set(dirs).size, dirs.length);
    assert.ok(run.attempts.every(({ empty }) => empty));
    assert.ok(
      run.attempts.every(
        ({ cwd, dir }) => path.basename(cwd) === path.basename(dir)
      )
    );

    for (const dir of dirs) {
      assert.ok(!fs.existsSync(dir), `${dir} is still there`);
      assert.ok(!dir.startsWith(run.out));
    }

    assertSanitized(run);
  });

  void test("keeps 149 of 150 pairs when one fails three times, and fails the run", () => {
    const run = capture({
      filters: [],
      steps: {
        "de-DE/arnold-warmup": ["missing-media"],
        "ja-JP/plan-detail": ["wrong-language", "clipped", "missing-media"],
      },
    });

    assert.equal(run.status, 1);
    assert.equal(
      run.stderr,
      "plan-detail in ja (ja-JP): failed: wrong-language, clipped, missing-media\n"
    );

    const { manifest } = run;
    assert.equal(manifest.ok, false);
    assert.equal(manifest.complete, true);
    assert.deepEqual(manifest.counts, {
      attempts: 153,
      captured: 149,
      failed: 1,
      planned: 150,
    });
    assert.deepEqual(manifest.failures, [
      {
        appLanguage: "ja",
        folder: "ja-JP",
        reasons: ["wrong-language", "clipped", "missing-media"],
        scene: "plan-detail",
      },
    ]);

    const failed = captureOf(manifest, "ja-JP", "plan-detail");
    assert.equal(failed.outcome, "failed");
    assert.equal(failed.bare, null);
    assert.equal(failed.framed, null);
    assert.deepEqual(failed.attempts, [
      { attempt: 1, outcome: "failed", reason: "wrong-language" },
      { attempt: 2, outcome: "failed", reason: "clipped" },
      { attempt: 3, outcome: "failed", reason: "missing-media" },
    ]);

    // Never a fourth attempt, and the run went on after it.
    assert.equal(
      run.attempts.filter(
        ({ folder, scene }) => folder === "ja-JP" && scene === "plan-detail"
      ).length,
      3
    );
    assert.equal(run.attempts.length, 153);
    assert.equal(
      captureOf(manifest, "de-DE", "arnold-warmup").attempts.length,
      2
    );

    // Every other pair is there, ready to download, and nothing of the
    // failed one.
    const expected = LANGUAGES.flatMap(([, folder]) =>
      SCENES.flatMap((scene) =>
        folder === "ja-JP" && scene === "plan-detail"
          ? []
          : pairFiles(folder, scene)
      )
    );

    assert.equal(expected.length, 298);
    assert.deepEqual(
      filesUnder(run.out),
      ["manifest.json", ...expected].toSorted()
    );

    for (const entry of manifest.captures) {
      if (entry.outcome === "captured") {
        assert.equal(entry.bare.sha256, sha256Of(run.out, entry.bare.path));
        assert.equal(entry.framed.sha256, sha256Of(run.out, entry.framed.path));
      }
    }

    assertSanitized(run);
  });

  void test("reports a reason outside the contract, and the command's words, as unreported", () => {
    const run = capture({
      env: { ...ENV, MARKETING_PROGRESS: "1" },
      steps: { "en-US/library": [`gave up ${EMAIL}`, "app-crashed"] },
    });

    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stderr, /\[en 1\/4\] library — attempt 1\/3 started/u);
    assert.match(run.stderr, /failed in \d+s \(unreported\), retrying/u);
    assert.match(run.stderr, /attempt 3\/3 captured and framed in \d+s/u);
    assert.match(run.stderr, /4\/4 processed in \d+s, ~0 min left/u);
    assert.deepEqual(JSON.parse(run.stdout), run.manifest);
    assert.deepEqual(captureOf(run.manifest, "en-US", "library").attempts, [
      { attempt: 1, outcome: "failed", reason: "unreported" },
      { attempt: 2, outcome: "failed", reason: "app-crashed" },
      { attempt: 3, outcome: "captured" },
    ]);
    assertSanitized(run);
  });

  void test("refuses a Bare screenshot that isn't one, or one with another pair's pixels", () => {
    addToPool("small", screen(9001, [BARE[0], BARE[1] - 1]));
    addToPool("twin", screen(9002));

    const run = capture({
      steps: {
        "en-US/exercise-cable-bar-curl": ["pool:twin"],
        "en-US/library": ["pool:small", "pool:small", "pool:small"],
        "uk-UA/library": ["pool:twin", "pool:twin"],
      },
    });

    assert.equal(run.status, 1);
    const { manifest } = run;

    assert.deepEqual(
      captureOf(manifest, "en-US", "library").attempts,
      [1, 2, 3].map((attempt) => ({
        attempt,
        outcome: "failed",
        problems: [
          "1206×2621; a Bare screenshot is exactly 1206×2622, never resized",
        ],
        reason: "invalid-screenshot",
      }))
    );

    // The first pair keeps its screen; a later attempt showing it again, as
    // a screen left from the previous Scene would, is retried.
    assert.equal(
      captureOf(manifest, "en-US", "exercise-cable-bar-curl").outcome,
      "captured"
    );
    assert.deepEqual(captureOf(manifest, "uk-UA", "library").attempts, [
      ...[1, 2].map((attempt) => ({
        attempt,
        outcome: "failed",
        problems: ["same pixels as en-US/exercise-cable-bar-curl"],
        reason: "duplicate",
      })),
      { attempt: 3, outcome: "captured" },
    ]);

    assert.deepEqual(manifest.failures, [
      {
        appLanguage: "en",
        folder: "en-US",
        reasons: [
          "invalid-screenshot",
          "invalid-screenshot",
          "invalid-screenshot",
        ],
        scene: "library",
      },
    ]);

    assert.deepEqual(
      filesUnder(run.out),
      [
        "manifest.json",
        ...pairFiles("en-US", "exercise-cable-bar-curl"),
        ...pairFiles("uk-UA", "library"),
        ...pairFiles("uk-UA", "exercise-cable-bar-curl"),
      ].toSorted()
    );
  });

  void test("stops an attempt that runs past its timeout", () => {
    const run = capture({
      args: ["--attempt-timeout", "1"],
      filters: ["--scenes", "library", "--languages", "en"],
      steps: { "en-US/library": ["hang", "hang", "hang"] },
    });

    assert.equal(run.status, 1);
    assert.deepEqual(
      captureOf(run.manifest, "en-US", "library").attempts.map(
        (/** @type {any} */ attempt) => attempt.reason
      ),
      ["timed-out", "timed-out", "timed-out"]
    );

    // Nothing an attempt started outlives it.
    assert.equal(run.pids.length, 3);
    assertGone(run.pids);
  });

  void test("ends whatever a finished attempt left running", () => {
    const run = capture({
      filters: ["--scenes", "library", "--languages", "en"],
      steps: { "en-US/library": ["orphan"] },
    });

    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.pids.length, 1);
    assertGone(run.pids);
  });

  void test("ends the running attempt when the run gets SIGINT", () =>
    interruptRun("SIGINT"));

  void test("ends the running attempt when the run gets SIGTERM", () =>
    interruptRun("SIGTERM"));

  void test("counts a command that can't start as a failed attempt", () => {
    const run = capture({
      command: [path.join(tempDir(), "no-such-driver")],
      filters: ["--scenes", "library", "--languages", "en"],
    });

    assert.equal(run.status, 1);
    assert.deepEqual(run.manifest.failures, [
      {
        appLanguage: "en",
        folder: "en-US",
        reasons: ["not-started", "not-started", "not-started"],
        scene: "library",
      },
    ]);
  });

  void test("refuses provenance that isn't, or that holds a private value, before any attempt", () => {
    const dir = tempDir();

    const cases = [
      [
        { ...PROVENANCE, sourceCommit: "main" },
        "sourceCommit: not a full commit hash",
      ],
      [
        { ...PROVENANCE, device: "line\nbreak" },
        "device: not a short one-line label",
      ],
      [
        { ...PROVENANCE, tools: { maestro: 2 } },
        "tools.maestro: not a version",
      ],
      [{ ...PROVENANCE, extra: "x" }, "extra: unknown key"],
      [
        { ...PROVENANCE, media: `token ${TOKEN}` },
        "holds the value of a private SCREENSHOTS_* variable",
      ],
    ];

    for (const [index, [provenance, problem]] of cases.entries()) {
      const file = path.join(dir, `provenance-${index}.json`);
      fs.writeFileSync(file, JSON.stringify(provenance));
      const run = capture({ provenance: file });

      assert.equal(run.status, 1);
      assert.ok(run.stderr.includes(problem), run.stderr);
      assert.ok(!run.stderr.includes(TOKEN));
      assert.deepEqual(run.attempts, []);
      assert.ok(!fs.existsSync(run.out));
    }
  });

  void test("refuses an output directory that isn't empty", () => {
    const out = path.join(tempDir(), "out");
    fs.mkdirSync(out);
    fs.writeFileSync(path.join(out, "stale.png"), "");

    const run = capture({ out });

    assert.equal(run.status, 1);
    assert.match(run.stderr, /--out: .* is not empty/u);
    assert.deepEqual(run.attempts, []);
    assert.deepEqual(filesUnder(out), ["stale.png"]);
  });

  void test("refuses run options it doesn't take, and run without them", () => {
    const out = path.join(tempDir(), "out");
    const base = ["--out", out, "--provenance", provenanceFile];
    const command = ["--", process.execPath, "-e", ""];

    for (const args of [
      ["run", ...base],
      ["run", ...base, "--"],
      ["run", "--provenance", provenanceFile, ...command],
      ["run", "--out", out, ...command],
      ["run", ...base, "--root", out, ...command],
      ["run", ...base, "--attempt-timeout", "0", ...command],
      ["run", ...base, "--attempt-timeout", "1.5", ...command],
      ["plan", ...command],
      ["check", "--out", out],
      ["frame", "--provenance", provenanceFile],
    ]) {
      const result = runScript(args);
      assert.equal(result.status, 2, args.join(" "));
      assert.match(result.stderr, /^Usage:/u);
    }

    assert.ok(!fs.existsSync(out));
  });
});
