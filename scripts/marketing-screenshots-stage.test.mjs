/// <reference types="node" />
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

import { decodePng, encodePng } from "./png-pixels.mjs";

// The stage command, as the workflow runs it: a capture run's output, made by
// the public run command with a controlled one-attempt command, staged into
// temporary Git checkouts. Each test reads what the checkout's index, working
// tree and the review material hold afterwards.

const SCRIPT = fileURLToPath(
  new URL("marketing-screenshots.mjs", import.meta.url)
);

const BARE = [1206, 2622];

// The real selection makes 150 pairs, and each run and staging decodes,
// frames and compares every one, so by default the tests use a selection
// config of their own: two of its Scenes in every App language, 30 pairs. The
// real config gives the 300 → 300 numbers where refusing costs nothing.
// MARKETING_STAGE_FULL=1 runs every test on the real selection instead: the
// whole 150-pair replacement, 300 November files out and 300 in, takes some
// minutes.
const FULL = process.env.MARKETING_STAGE_FULL === "1";

const SCENES = FULL
  ? [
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
    ]
  : ["bench-press", "library"];

const REAL_CONFIG = fileURLToPath(
  new URL("../marketing/screenshots/selection.json", import.meta.url)
);

const FOLDERS = [
  "en-US",
  "uk-UA",
  "es-ES",
  "ca-ES",
  "fr-FR",
  "de-DE",
  "it-IT",
  "pt-BR",
  "pt-PT",
  "pl-PL",
  "zh-Hans-CN",
  "zh-Hant-TW",
  "ja-JP",
  "ko-KR",
  "nl-NL",
];

// The collection's pairs: every Scene in every App language.
const PAIRS = SCENES.length * FOLDERS.length;

// The November collection's ten scenes, under every folder.
const NOVEMBER = [
  "arnold-generated-plan",
  "workout-log-set",
  "workout-summary-prs",
  "arnold-change-weight",
  "exercise-progress",
  "next-workout",
  "update-plan",
  "exercise-video",
  "workout-history",
  "arnold-model-picker",
];

const SHOTS = "marketing/screenshots";
const COLLECTION = `${SHOTS}/collection.json`;

// Files no staging may change, byte for byte.
const PROTECTED = {
  "apps/site/public/screens/home.png": "site home export",
  [`${SHOTS}/app-store/iphone-6.9/en-US/01.png`]: "store listing en-US 01",
  [`${SHOTS}/app-store/iphone-6.9/uk/01.png`]: "store listing uk 01",
  [`${SHOTS}/capture-manifest-2026-11-21.json`]:
    '{ "captured": "2026-11-21" }\n',
};

const EMAIL = "athlete.private@example.com";
const TOKEN = ["library", "access", "0000", "screenshots"].join("-");

const COMMIT = "5a911a50d3c0b2e9f1a4c7b8e6d5f4a3b2c1d0e9";

const ENV = {
  PATH: process.env.PATH ?? "",
  SCREENSHOTS_LIBRARY_TOKEN: TOKEN,
  SCREENSHOTS_USER_EMAIL: EMAIL,
};

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_AUTHOR_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
};

/**
 * @param {string} sourceCommit The run's source commit.
 * @param {string} maestro Its Maestro version.
 */
const provenance = (sourceCommit, maestro = "2.1.0") => ({
  device: "iPhone 18 Pro (iOS 27.2)",
  fixtures: "athlete-2026.12.13",
  media: "fitme-library 0123456789abcdef",
  sourceCommit,
  tools: { maestro, node: "26.1.0", xcode: "27.0" },
});

// The one-attempt command: copies the screenshot the script names for its
// folder and Scene from the pool, or fails with a reason.
const ATTEMPT = `
import fs from "node:fs";
import path from "node:path";

const script = JSON.parse(fs.readFileSync(process.argv[2], "utf-8"));
const key = process.env.MARKETING_FOLDER + "/" + process.env.MARKETING_SCENE;
const name = script.screens[key] ?? key.replace("/", "__");
const dir = process.env.MARKETING_ATTEMPT_DIR;

if (name === "fail") {
  fs.writeFileSync(path.join(dir, "reason"), "clipped\\n");
  process.exitCode = 1;
} else {
  fs.copyFileSync(path.join(script.pool, name + ".png"), path.join(dir, "bare.png"));
}
`;

/** @type {string[]} */
const tempDirs = [];

after(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { force: true, recursive: true });
  }
});

const tempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "marketing-stage-"));
  tempDirs.push(dir);

  return dir;
};

/**
 * @param {string} cwd Repository directory.
 * @param {string[]} args Command arguments.
 * @returns {string} What git printed.
 */
const git = (cwd, ...args) => {
  const child = spawnSync("git", args, {
    cwd,
    encoding: "utf-8",
    env: GIT_ENV,
    maxBuffer: 64 * 1024 * 1024,
  });

  if (child.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${child.stderr}`);
  }

  return child.stdout;
};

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
 * A uniform RGB screen in a colour no other seed has.
 * @param {number} seed Which screen.
 * @param {{text?: string}} [options] A tEXt chunk to carry.
 */
const screen = (seed, { text } = {}) => {
  const [width, height] = BARE;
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
    ...(text === undefined
      ? []
      : [pngChunk("tEXt", Buffer.from(`Comment\0${text}`))]),
    pngChunk("IDAT", zlib.deflateSync(rows, { level: 1 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
};

/**
 * Writes files under a directory.
 * @param {string} root The directory.
 * @param {Record<string, Buffer | string>} files Paths and contents.
 */
const writeFiles = (root, files) => {
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }
};

/** Shared: the attempt command, its pool and the checkouts tests copy. */
let attempt = "";

/** The two-Scene selection config. */
let config = "";
let pool = "";

/** The November checkout, before any replacement. */
let november = "";

/** The checkout once the first replacement is committed. */
let replaced = "";

/** The complete run the replacement staged. */
let fullRun = "";

/** What staging it printed and left. */
let replacement = {
  nameStatus: "",
  report: /** @type {Record<string, any>} */ ({}),
  reportMarkdown: "",
  status: /** @type {number | null} */ (null),
  stdout: "",
};

/**
 * @param {string} folder Source folder.
 * @param {string} scene Scene id.
 */
const pair = (folder, scene) => [
  `${SHOTS}/framed/${folder}/${scene}.png`,
  `${SHOTS}/iphone/${folder}/${scene}.png`,
];

/**
 * Runs the public command.
 * @param {string[]} args Its arguments.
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
 * A capture run through the public run command.
 * @param {{configFile?: string, filters?: string[], screens?: Record<string, string>, sourceCommit?: string, maestro?: string}} [options] The run.
 * @returns {string} Its output directory.
 */
const captureRun = ({
  configFile = config,
  filters = [],
  maestro,
  screens = {},
  sourceCommit = COMMIT,
} = {}) => {
  const dir = tempDir();
  const out = path.join(dir, "out");
  const scriptFile = path.join(dir, "script.json");
  const provenanceFile = path.join(dir, "provenance.json");
  fs.writeFileSync(scriptFile, JSON.stringify({ pool, screens }));
  fs.writeFileSync(
    provenanceFile,
    JSON.stringify(provenance(sourceCommit, maestro))
  );

  runScript([
    "run",
    "--config",
    configFile,
    ...filters,
    "--out",
    out,
    "--provenance",
    provenanceFile,
    "--",
    process.execPath,
    attempt,
    scriptFile,
  ]);

  return out;
};

/**
 * A copy of a checkout, so each test stages into its own.
 * @param {string} source The checkout.
 * @returns {string} The copy.
 */
const copyCheckout = (source) => {
  const dir = path.join(tempDir(), "checkout");
  fs.cpSync(source, dir, { recursive: true });

  return dir;
};

/**
 * A copy of a run's output, to tamper with.
 * @param {string} source The output.
 * @returns {string} The copy.
 */
const copyRun = (source) => {
  const dir = path.join(tempDir(), "out");
  fs.cpSync(source, dir, { recursive: true });

  return dir;
};

/**
 * Stages a run into a checkout through the public command.
 * @param {string} checkout The checkout.
 * @param {string} from The run's output.
 * @param {{configFile?: string, env?: Record<string, string>, report?: string}} [options] The selection config, report directory and environment.
 */
const stage = (checkout, from, { configFile = config, env, report } = {}) => {
  const reportDir = report ?? path.join(tempDir(), "review");

  const result = runScript(
    [
      "stage",
      "--config",
      configFile,
      "--from",
      from,
      "--report",
      reportDir,
      "--root",
      checkout,
    ],
    env
  );

  const read = (/** @type {string} */ name) => {
    const file = path.join(reportDir, name);

    return fs.existsSync(file) ? fs.readFileSync(file, "utf-8") : null;
  };

  const reportJson = read("report.json");

  return {
    ...result,
    nameStatus: git(
      checkout,
      "diff",
      "--cached",
      "--no-renames",
      "--name-status"
    ),
    report: reportJson === null ? null : JSON.parse(reportJson),
    reportDir,
    reportMarkdown: read("report.md"),
    // Changes left in the working tree, outside the index.
    unstaged:
      git(checkout, "diff", "--name-only") +
      git(checkout, "ls-files", "--others", "--exclude-standard"),
  };
};

/**
 * @param {string} nameStatus `git diff --name-status` output.
 * @returns {string[]} Its lines, sorted.
 */
const lines = (nameStatus) =>
  nameStatus.trim().split("\n").filter(Boolean).toSorted();

/**
 * @param {string} checkout A checkout.
 */
const assertProtected = (checkout) => {
  for (const [file, content] of Object.entries(PROTECTED)) {
    assert.equal(
      fs.readFileSync(path.join(checkout, file), "utf-8"),
      content,
      file
    );
  }
};

/** @param {Uint8Array} bytes Bytes. */
const sha256Hex = (bytes) =>
  crypto.createHash("sha256").update(bytes).digest("hex");

/**
 * Rewrites a run output's manifest.
 * @param {string} out The run's output.
 * @param {(manifest: Record<string, any>) => void} change What to change.
 */
const editManifest = (out, change) => {
  const file = path.join(out, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(file, "utf-8"));
  change(manifest);
  fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
};

/**
 * Replaces a file in a run's output and its hash in the manifest.
 * @param {string} out The run's output.
 * @param {string} file The file's path.
 * @param {Buffer} bytes Its new bytes.
 */
const replaceRunFile = (out, file, bytes) => {
  fs.writeFileSync(path.join(out, file), bytes);
  editManifest(out, (manifest) => {
    for (const capture of manifest.captures) {
      for (const kind of ["bare", "framed"]) {
        if (capture[kind]?.path === file) {
          capture[kind].sha256 = sha256Hex(bytes);
        }
      }
    }
  });
};

/**
 * @param {string} from The downloaded language artifacts.
 * @param {string[]} [filters] The dispatch selection.
 */
const combine = (from, filters = []) => {
  const out = path.join(tempDir(), "run");

  const result = runScript(
    ["combine", "--config", config, "--from", from, "--out", out, ...filters],
    { ...ENV, GITHUB_SHA: COMMIT }
  );

  return { ...result, out };
};

const FILTERS = ["--scenes", "library,bench-press", "--languages", "en,uk"];

before(() => {
  const dir = tempDir();
  attempt = path.join(dir, "attempt.mjs");
  fs.writeFileSync(attempt, ATTEMPT);
  pool = path.join(dir, "pool");
  fs.mkdirSync(pool);
  config = FULL ? REAL_CONFIG : path.join(dir, "selection.json");

  if (!FULL) {
    const real = JSON.parse(fs.readFileSync(REAL_CONFIG, "utf-8"));
    fs.writeFileSync(
      config,
      JSON.stringify({
        ...real,
        scenes: real.scenes.filter((/** @type {{id: string}} */ scene) =>
          SCENES.includes(scene.id)
        ),
      })
    );
  }

  for (const [index, folder] of FOLDERS.entries()) {
    for (const [sceneIndex, scene] of SCENES.entries()) {
      fs.writeFileSync(
        path.join(pool, `${folder}__${scene}.png`),
        screen(index * SCENES.length + sceneIndex + 1)
      );
    }
  }

  fs.writeFileSync(path.join(pool, "changed.png"), screen(9000));

  // en-US's Library screen with its top-left pixel changed: the frame's
  // rounded corner hides it, so the Framed screenshot keeps its bytes.
  const corner = decodePng(
    fs.readFileSync(path.join(pool, "en-US__library.png"))
  );

  corner.pixels.set([200, 10, 10], 0);
  fs.writeFileSync(path.join(pool, "corner.png"), encodePng(corner));

  november = path.join(dir, "november");
  writeFiles(november, {
    ...PROTECTED,
    ...Object.fromEntries(
      FOLDERS.flatMap((folder) =>
        NOVEMBER.flatMap((scene) =>
          pair(folder, scene).map((file) => [file, `november ${file}`])
        )
      )
    ),
  });
  git(november, "init", "-q", "-b", "main");
  git(november, "add", "-A");
  git(november, "commit", "-q", "-m", "November collection");

  // Exercise the same per-language split and join as a full dispatch.
  const artifacts = tempDir();
  const { languages } = JSON.parse(fs.readFileSync(config, "utf-8"));

  for (const language of Object.keys(languages).toReversed()) {
    const out = captureRun({ filters: ["--languages", language] });
    fs.renameSync(out, path.join(artifacts, `marketing-language-${language}`));
  }

  const combined = combine(artifacts);
  assert.equal(combined.status, 0, combined.stderr);
  fullRun = combined.out;
  replaced = copyCheckout(november);
  const staged = stage(replaced, fullRun);
  replacement = {
    nameStatus: staged.nameStatus,
    report: staged.report,
    reportMarkdown: staged.reportMarkdown ?? "",
    status: staged.status,
    stdout: staged.stdout,
  };
  git(replaced, "commit", "-q", "-m", "first replacement");
});

void describe("language artifacts", () => {
  void test("keeps a single filtered language intact when downloaded flat", () => {
    const filters = ["--languages", "uk", "--scenes", "library"];
    const from = captureRun({ filters });
    const combined = combine(from, filters);
    assert.equal(combined.status, 0, combined.stderr);
    assert.equal(
      fs.readFileSync(path.join(combined.out, "manifest.json"), "utf-8"),
      fs.readFileSync(path.join(from, "manifest.json"), "utf-8")
    );
  });

  void test("requires each selected language and accepts a retry beside the original successes", () => {
    const from = tempDir();

    const en = captureRun({
      filters: ["--languages", "en", "--scenes", "library,bench-press"],
    });

    fs.renameSync(en, path.join(from, "marketing-language-en"));
    assert.equal(combine(from, FILTERS).status, 1);

    const uk = path.join(from, "marketing-language-uk");
    const filters = ["--languages", "uk", "--scenes", "library,bench-press"];

    const failed = captureRun({
      filters,
      screens: { "uk-UA/library": "fail" },
    });

    fs.renameSync(failed, uk);
    assert.equal(combine(from, FILTERS).status, 1);
    fs.renameSync(uk, failed);
    fs.renameSync(captureRun({ filters }), uk);
    const retry = combine(from, FILTERS);
    assert.equal(retry.status, 0, retry.stderr);

    const manifest = JSON.parse(
      fs.readFileSync(path.join(retry.out, "manifest.json"), "utf-8")
    );

    assert.equal(manifest.complete, false);
    assert.equal(manifest.counts.captured, 4);
    assert.deepEqual(manifest.selection.languages, ["en", "uk"]);
    assert.equal(
      combine(from, ["--languages", "en,uk", "--scenes", "library"]).status,
      1
    );

    editManifest(uk, (entry) => {
      entry.provenance.tools.maestro = "other";
    });
    assert.match(combine(from, FILTERS).stderr, /tools differ/u);
    editManifest(uk, (entry) => {
      entry.provenance = provenance("a".repeat(40));
    });
    assert.equal(combine(from, FILTERS).status, 1);
  });
});

void describe("the first complete replacement", () => {
  void test("stages the 300 November files' removal and the whole new collection as one change", () => {
    assert.equal(replacement.status, 0, replacement.stdout);
    const changes = lines(replacement.nameStatus);
    const removed = changes.filter((line) => line.startsWith("D\t"));
    const added = changes.filter((line) => line.startsWith("A\t"));
    assert.equal(removed.length, 300);
    assert.equal(added.length, PAIRS * 2 + 1);
    assert.equal(changes.length, 300 + PAIRS * 2 + 1);

    if (FULL) {
      assert.equal(PAIRS, 150);
      assert.equal(added.length, 301);
    }

    assert.deepEqual(
      removed,
      FOLDERS.flatMap((folder) =>
        NOVEMBER.flatMap((scene) => pair(folder, scene))
      )
        .map((file) => `D\t${file}`)
        .toSorted()
    );
    assert.deepEqual(
      added,
      [
        COLLECTION,
        ...FOLDERS.flatMap((folder) =>
          SCENES.flatMap((scene) => pair(folder, scene))
        ),
      ]
        .map((file) => `A\t${file}`)
        .toSorted()
    );
  });

  void test("keeps the November manifest, the Store listing and the site exports", () => {
    assertProtected(replaced);
  });

  void test("records where the November collection stays, and every pair's run", () => {
    const base = git(replaced, "rev-parse", "HEAD~1").trim();

    const record = JSON.parse(
      fs.readFileSync(path.join(replaced, COLLECTION), "utf-8")
    );

    assert.equal(record.previousCollection, base);
    assert.equal(record.captures.length, PAIRS);
    assert.deepEqual(Object.values(record.runs), [
      provenance("5a911a50d3c0b2e9f1a4c7b8e6d5f4a3b2c1d0e9"),
    ]);
    assert.equal(
      git(
        replaced,
        "show",
        `${record.previousCollection}:${SHOTS}/framed/en-US/next-workout.png`
      ),
      `november ${SHOTS}/framed/en-US/next-workout.png`
    );
    const [first] = record.captures;
    assert.equal(first.scene, "bench-press");
    assert.equal(first.appLanguage, "en");
    assert.equal(
      first.bare.sha256,
      sha256Hex(fs.readFileSync(path.join(replaced, first.bare.path)))
    );
  });

  void test("reports additions and removals, grouped, outside the repository", () => {
    assert.equal(replacement.report.mode, "replacement");
    assert.equal(replacement.report.changed, true);
    assert.equal(replacement.report.additions.length, PAIRS);
    assert.equal(replacement.report.removals.length, 300);
    assert.equal(replacement.report.changes.length, 0);
    assert.match(
      replacement.reportMarkdown,
      /^# Marketing screenshots: the first complete replacement$/mu
    );
    assert.match(
      replacement.reportMarkdown,
      new RegExp(`^- \`iphone/en-US\`: ${SCENES.join(", ")}$`, "mu")
    );
    assert.match(
      replacement.reportMarkdown,
      /^- `framed\/nl-NL`: arnold-change-weight, arnold-generated-plan, /mu
    );
    assert.ok(replacement.reportMarkdown.length < 60_000);

    for (const text of [
      replacement.reportMarkdown,
      JSON.stringify(replacement.report),
    ]) {
      assert.ok(!text.includes(EMAIL));
      assert.ok(!text.includes(TOKEN));
    }
  });

  void test("refuses a filtered run before the collection is replaced", () => {
    const checkout = copyCheckout(november);

    const result = stage(
      checkout,
      captureRun({ configFile: REAL_CONFIG, filters: FILTERS }),
      { configFile: REAL_CONFIG }
    );

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /doesn't hold the complete collection yet \(300 tracked files outside it, 300 of its files missing\)/u
    );
    assert.equal(result.nameStatus, "");
    assert.equal(result.unstaged, "");
    assert.equal(result.report, null);
  });
});

void describe("a refresh once the collection is replaced", () => {
  void test("a complete run with the same pixels stages nothing, whatever its bytes or provenance", () => {
    const checkout = copyCheckout(replaced);
    // The committed bytes differ from the run's, as another Node's zlib
    // would make them; the pixels are the same.
    const file = `${SHOTS}/iphone/de-DE/library.png`;
    const image = decodePng(fs.readFileSync(path.join(checkout, file)));
    fs.writeFileSync(path.join(checkout, file), encodePng(image, { level: 1 }));
    git(checkout, "commit", "-q", "-am", "re-encoded");

    // The same pixels from a later run: another source commit and tools.
    const rerun = copyRun(fullRun);
    editManifest(rerun, (manifest) => {
      manifest.provenance = provenance(
        "1111111111111111111111111111111111111111",
        "2.2.0"
      );
    });

    const result = stage(checkout, rerun);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.nameStatus, "");
    assert.equal(result.unstaged, "");
    assert.equal(result.report.changed, false);
    assert.equal(result.report.unchanged.length, PAIRS);
    assert.deepEqual(result.report.staged, []);
    assert.match(
      result.reportMarkdown,
      /No image changed: nothing is staged\./u
    );
    assert.equal(JSON.parse(result.stdout).changed, false);
  });

  void test("a filtered run stages only its changed pairs and their record", () => {
    const checkout = copyCheckout(replaced);

    const recordBefore = JSON.parse(
      fs.readFileSync(path.join(checkout, COLLECTION), "utf-8")
    );

    const rerun = captureRun({
      filters: FILTERS,
      screens: { "uk-UA/library": "changed" },
      sourceCommit: "2222222222222222222222222222222222222222",
    });

    const result = stage(checkout, rerun);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(lines(result.nameStatus), [
      `M\t${SHOTS}/collection.json`,
      ...pair("uk-UA", "library").map((file) => `M\t${file}`),
    ]);
    assert.equal(result.unstaged, "");
    assertProtected(checkout);

    const recordAfter = JSON.parse(
      fs.readFileSync(path.join(checkout, COLLECTION), "utf-8")
    );

    assert.equal(
      recordAfter.previousCollection,
      recordBefore.previousCollection
    );

    const changedIndex = recordAfter.captures.findIndex(
      (/** @type {{bare: {path: string}}} */ entry) =>
        entry.bare.path === `${SHOTS}/iphone/uk-UA/library.png`
    );

    assert.deepEqual(
      recordAfter.captures.filter(
        (/** @type {unknown} */ _, /** @type {number} */ index) =>
          index !== changedIndex
      ),
      recordBefore.captures.filter(
        (/** @type {unknown} */ _, /** @type {number} */ index) =>
          index !== changedIndex
      )
    );
    assert.deepEqual(
      Object.values(recordAfter.runs)
        .map((run) => /** @type {{sourceCommit: string}} */ (run).sourceCommit)
        .toSorted(),
      [
        "2222222222222222222222222222222222222222",
        "5a911a50d3c0b2e9f1a4c7b8e6d5f4a3b2c1d0e9",
      ]
    );
    assert.equal(
      recordAfter.captures[changedIndex].run !==
        recordBefore.captures[changedIndex].run,
      true
    );

    assert.equal(result.report.mode, "refresh");
    assert.deepEqual(
      result.report.changes.map(
        (/** @type {{folder: string, scene: string}} */ change) =>
          `${change.folder}/${change.scene}`
      ),
      ["uk-UA/library"]
    );
    assert.deepEqual(result.report.changes[0].difference, {
      box: { height: BARE[1], width: BARE[0], x: 0, y: 0 },
      pixels: BARE[0] * BARE[1],
    });
    assert.equal(result.report.unchanged.length, 3);
    assert.deepEqual(result.report.additions, []);
    assert.deepEqual(result.report.removals, []);
    assert.ok(result.report.changes[0].framedDifference.pixels > 0);
    assert.match(
      result.reportMarkdown,
      /^\| library \| uk \| `uk-UA` \| 3162132 px in 1206×2622 at \(0, 0\) \| \d+ px in \d+×\d+ at \(\d+, \d+\) \|$/mu
    );
  });

  void test("a pair whose change the frame hides stages only its Bare screenshot", () => {
    const checkout = copyCheckout(replaced);
    const [framed, bare] = pair("en-US", "library");

    const rerun = captureRun({
      filters: ["--scenes", "library", "--languages", "en"],
      screens: { "en-US/library": "corner" },
      sourceCommit: "4444444444444444444444444444444444444444",
    });

    assert.ok(
      fs
        .readFileSync(path.join(rerun, framed))
        .equals(fs.readFileSync(path.join(checkout, framed)))
    );

    const result = stage(checkout, rerun);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(lines(result.nameStatus), [
      `M\t${SHOTS}/collection.json`,
      `M\t${bare}`,
    ]);
    assert.equal(result.unstaged, "");
    assertProtected(checkout);
    assert.deepEqual(result.report.staged, [`${SHOTS}/collection.json`, bare]);
    assert.deepEqual(result.report.changes[0].difference, {
      box: { height: 1, width: 1, x: 0, y: 0 },
      pixels: 1,
    });
    assert.deepEqual(result.report.changes[0].framedDifference, {
      box: null,
      pixels: 0,
    });
    assert.match(
      result.reportMarkdown,
      /^\| library \| en \| `en-US` \| 1 px in 1×1 at \(0, 0\) \| none \|$/mu
    );

    const record = JSON.parse(
      fs.readFileSync(path.join(checkout, COLLECTION), "utf-8")
    );

    const entry = record.captures.find(
      (/** @type {{bare: {path: string}}} */ capture) =>
        capture.bare.path === bare
    );

    assert.equal(
      entry.framed.sha256,
      sha256Hex(fs.readFileSync(path.join(checkout, framed)))
    );
    assert.equal(
      entry.bare.sha256,
      sha256Hex(fs.readFileSync(path.join(rerun, bare)))
    );
  });

  void test("rolls back a refresh that would duplicate another pair of the collection", () => {
    const checkout = copyCheckout(replaced);

    const rerun = captureRun({
      filters: ["--scenes", "library", "--languages", "en"],
      screens: { "en-US/library": "uk-UA__library" },
      sourceCommit: "3333333333333333333333333333333333333333",
    });

    const result = stage(checkout, rerun);
    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /iphone\/uk-UA\/library\.png: same pixels as marketing\/screenshots\/iphone\/en-US\/library\.png/u
    );
    assert.match(result.stderr, /nothing staged/u);
    assert.equal(result.nameStatus, "");
    assert.equal(result.unstaged, "");
    assert.equal(result.report, null);
  });
});

void describe("a Scene added to the selection", () => {
  const ADDED = "added-scene";

  /** The selection with the new Scene, last. */
  let grown = "";

  before(() => {
    grown = path.join(tempDir(), "selection.json");
    const selection = JSON.parse(fs.readFileSync(config, "utf-8"));
    selection.scenes.push({ description: "A new Scene", id: ADDED });
    fs.writeFileSync(grown, JSON.stringify(selection));

    for (const [index, folder] of FOLDERS.entries()) {
      fs.writeFileSync(
        path.join(pool, `${folder}__${ADDED}.png`),
        screen(8000 + index)
      );
    }
  });

  void test("its own run in every App language adds its pairs and leaves the rest", () => {
    const checkout = copyCheckout(replaced);

    const recordBefore = JSON.parse(
      fs.readFileSync(path.join(checkout, COLLECTION), "utf-8")
    );

    const result = stage(
      checkout,
      captureRun({ configFile: grown, filters: ["--scenes", ADDED] }),
      { configFile: grown }
    );

    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(
      lines(result.nameStatus),
      [
        `M\t${COLLECTION}`,
        ...FOLDERS.flatMap((folder) => pair(folder, ADDED)).map(
          (file) => `A\t${file}`
        ),
      ].toSorted()
    );
    assert.equal(result.unstaged, "");
    assertProtected(checkout);
    assert.equal(result.report.mode, "refresh");
    assert.equal(result.report.additions.length, FOLDERS.length);

    const record = JSON.parse(
      fs.readFileSync(path.join(checkout, COLLECTION), "utf-8")
    );

    assert.equal(record.previousCollection, recordBefore.previousCollection);
    assert.equal(record.captures.length, PAIRS + FOLDERS.length);
    assert.deepEqual(
      record.captures.filter(
        (/** @type {{scene: string}} */ { scene }) => scene !== ADDED
      ),
      recordBefore.captures
    );
  });

  void test("a run without all of its pairs is refused", () => {
    const checkout = copyCheckout(replaced);

    const result = stage(
      checkout,
      captureRun({
        configFile: grown,
        filters: ["--scenes", ADDED, "--languages", "en,uk"],
      }),
      { configFile: grown }
    );

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /\(0 tracked files outside it, 30 of its files missing\)/u
    );
    assert.equal(result.nameStatus, "");
  });
});

void describe("refused run outputs", () => {
  /** @type {string} */
  let filtered = "";

  before(() => {
    filtered = captureRun({ filters: FILTERS });
  });

  /**
   * Stages a tampered copy of the filtered run into a replaced checkout and
   * checks nothing was staged or written.
   * @param {(out: string) => void} tamper What to change.
   * @param {RegExp} problem What the refusal says.
   */
  const refuses = (tamper, problem) => {
    const checkout = copyCheckout(replaced);
    const out = copyRun(filtered);
    tamper(out);
    const result = stage(checkout, out);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, problem);
    assert.equal(result.nameStatus, "");
    assert.equal(result.unstaged, "");
    assert.equal(result.report, null);
    assertProtected(checkout);
  };

  void test("a failed run", () => {
    const checkout = copyCheckout(replaced);

    const out = captureRun({
      filters: FILTERS,
      screens: { "en-US/library": "fail" },
    });

    const result = stage(checkout, out);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /the run failed \(1 pair not captured\)/u);
    assert.equal(result.nameStatus, "");
    assert.equal(result.unstaged, "");
  });

  void test("a manifest missing a requested pair", () => {
    refuses(
      (out) =>
        editManifest(out, (manifest) => {
          manifest.captures.pop();
        }),
      /captures: 3 pairs for a selection of 4/u
    );
  });

  void test("a manifest claiming a filtered run is complete", () => {
    refuses(
      (out) =>
        editManifest(out, (manifest) => {
          manifest.complete = true;
        }),
      /complete: says true, but its selection is not the whole collection/u
    );
  });

  void test("an unrequested pair in the output", () => {
    refuses((out) => {
      fs.mkdirSync(path.join(out, SHOTS, "iphone/de-DE"), { recursive: true });
      fs.copyFileSync(
        path.join(out, SHOTS, "iphone/en-US/library.png"),
        path.join(out, SHOTS, "iphone/de-DE/library.png")
      );
    }, /iphone\/de-DE\/library\.png: unrequested/u);
  });

  void test("a pair that isn't the bytes the manifest hashed", () => {
    refuses((out) => {
      fs.copyFileSync(
        path.join(out, SHOTS, "iphone/en-US/bench-press.png"),
        path.join(out, SHOTS, "iphone/en-US/library.png")
      );
    }, /iphone\/en-US\/library\.png: not the bytes manifest\.json hashed/u);
  });

  void test("two pairs with the same pixels", () => {
    refuses((out) => {
      for (const kind of ["iphone", "framed"]) {
        replaceRunFile(
          out,
          `${SHOTS}/${kind}/uk-UA/library.png`,
          fs.readFileSync(path.join(out, SHOTS, kind, "en-US/library.png"))
        );
      }
    }, /iphone\/uk-UA\/library\.png: same pixels as marketing\/screenshots\/iphone\/en-US\/library\.png/u);
  });

  void test("a screenshot carrying text besides its image", () => {
    refuses((out) => {
      replaceRunFile(
        out,
        `${SHOTS}/iphone/en-US/library.png`,
        screen(4242, { text: EMAIL })
      );
    }, /iphone\/en-US\/library\.png: carries tEXt besides its image/u);
  });

  void test("a manifest holding a private value", () => {
    refuses(
      (out) =>
        editManifest(out, (manifest) => {
          manifest.note = TOKEN;
        }),
      /holds the value of a private SCREENSHOTS_\* variable/u
    );
  });
});

void describe("the checkout and report directory", () => {
  void test("refuses an index that already holds staged changes", () => {
    const checkout = copyCheckout(replaced);
    fs.writeFileSync(path.join(checkout, "notes.txt"), "mine");
    git(checkout, "add", "notes.txt");
    const result = stage(checkout, fullRun);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /already holds staged changes/u);
    assert.equal(lines(result.nameStatus).join("\n"), "A\tnotes.txt");
  });

  void test("refuses screenshots that differ from HEAD", () => {
    const checkout = copyCheckout(replaced);
    fs.rmSync(path.join(checkout, SHOTS, "framed/ko-KR/library.png"));
    const result = stage(checkout, fullRun);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /the screenshots differ from HEAD/u);
    assert.equal(result.nameStatus, "");
  });

  void test("refuses a report directory inside the repository", () => {
    const checkout = copyCheckout(replaced);

    const result = stage(checkout, fullRun, {
      report: path.join(checkout, "review"),
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /--report: .* is inside the repository/u);
    assert.equal(result.nameStatus, "");
    assert.equal(fs.existsSync(path.join(checkout, "review")), false);
  });

  void test("refuses filters, which come from the run", () => {
    const result = runScript([
      "stage",
      "--from",
      fullRun,
      "--report",
      tempDir(),
      "--scenes",
      "library",
    ]);

    assert.equal(result.status, 2);
    assert.match(result.stderr, /^Usage:/u);
  });
});
