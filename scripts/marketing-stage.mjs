/// <reference types="node" />
/// <reference lib="es2023.array" />

// Staging a capture run: the run's output (scripts/marketing-run.mjs) checked
// again from its files, applied to a checkout's collection and staged in its
// Git index as exactly the paths it changes, with review material written
// outside the repository. Nothing is committed and no pull request is opened:
// that is the workflow's.
//
// Two cases, told apart by what the checkout tracks:
// - The first complete replacement: the checkout doesn't hold exactly the
//   collection yet (the November captures are there). Only a complete run is
//   taken. Every tracked file under the Bare and Framed folders that isn't a
//   collection path is removed, every pair is added, and collection.json is
//   created, naming the commit the earlier collection stays in.
// - A refresh: the checkout holds exactly the collection, or lacks only pairs
//   the run brings (a new Scene's first run). A complete or a filtered run is
//   taken, and only its pairs whose pixels changed are
//   written, with their collection.json entries. A pair whose decoded pixels
//   are unchanged keeps its committed bytes and entry, so a run that differs
//   only in its provenance (another source commit, tool versions) or in its
//   PNG bytes stages nothing.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import {
  isObject,
  sha256,
  textOf,
  writeAtomically,
} from "./marketing-files.mjs";
import {
  holdsPrivate,
  parseProvenance,
  privateValues,
} from "./marketing-run.mjs";
import { decodePng, PngError, pngChunkTypes } from "./png-pixels.mjs";

/**
 * @typedef {import("./marketing-screenshots.mjs").Capture} Capture
 * @typedef {import("./marketing-screenshots.mjs").Plan} Plan
 * @typedef {import("./marketing-screenshots.mjs").Selection} Selection
 * @typedef {import("./marketing-screenshots.mjs").PairResult} PairResult
 * @typedef {import("./marketing-run.mjs").Provenance} Provenance
 * @typedef {import("./png-pixels.mjs").DecodedPng} DecodedPng
 * @typedef {{path: string, sha256: string}} StoredFile
 * @typedef {{appLanguage: string, bare: StoredFile, folder: string, framed: StoredFile, scene: string}} RunCapture
 * @typedef {RunCapture & {run: string}} CollectionEntry
 * @typedef {{captures: CollectionEntry[], previousCollection: string, runs: Record<string, Provenance>}} Collection
 * @typedef {{box: {height: number, width: number, x: number, y: number} | null, pixels: number}} Difference
 * @typedef {{appLanguage: string, bare: string, difference?: Difference | null, folder: string, framed: string, framedDifference?: Difference | null, scene: string}} ReportPair
 * @typedef {{checkPairs: (run: {plan: Plan, root: string, selection: Selection}) => {problems: string[], results: PairResult[]}, extraProblems: (selection: Selection, root: string) => string[], planRun: (options: {languages?: string[], scenes?: string[], selection: Selection}) => {plan?: Plan, problems: string[]}}} PlanTools
 */

const SCREENSHOTS_DIR = "marketing/screenshots";
const BARE_DIR = `${SCREENSHOTS_DIR}/iphone`;
const FRAMED_DIR = `${SCREENSHOTS_DIR}/framed`;

// The collection's own record, committed beside the screenshots.
export const COLLECTION_FILE = `${SCREENSHOTS_DIR}/collection.json`;

// What a staging may change. Everything else under marketing/screenshots/
// (the Store listing's sets, the November manifest, the frame layers, the
// Scene content) and the site's exports stay byte for byte.
const STAGED_ROOTS = [BARE_DIR, FRAMED_DIR, COLLECTION_FILE];
const PROTECTED_DIRS = [SCREENSHOTS_DIR, "apps/site/public/screens"];

const RUN_MANIFEST = "manifest.json";
const REPORT_JSON = "report.json";
const REPORT_MARKDOWN = "report.md";

// A run id is this many hex digits of its provenance's sha256.
const RUN_ID_LENGTH = 12;

// The only chunks a run writes: a PNG carrying anything else (text, a
// timestamp, a profile) didn't come from the run and isn't staged.
const IMAGE_CHUNKS = new Set(["IDAT", "IEND", "IHDR"]);

const COMMIT = /^[0-9a-f]{40}$/u;
const SHA256 = /^[0-9a-f]{64}$/u;

const RGBA = 4;

// Finder litters every folder it opens with .DS_Store (git-ignored).
const IGNORED = new Set([".DS_Store"]);

class StageError extends Error {
  /** @param {string[]} problems What's wrong. */
  constructor(problems) {
    super(problems.join("\n"));
    this.name = "StageError";
    this.problems = problems;
  }
}

/**
 * @param {unknown} value Parsed JSON.
 * @returns {string[] | null} A list of text, when it's one.
 */
const textList = (value) => {
  if (!Array.isArray(value)) {
    return null;
  }

  const items = value.map((item) => textOf(item));

  return items.every((item) => item !== undefined) ? items.map(String) : null;
};

/**
 * Writes a file of text.
 * @param {string} file Where.
 * @param {string} text What.
 */
const writeText = (file, text) => {
  writeAtomically(file, new TextEncoder().encode(text));
};

/**
 * Runs git in the checkout.
 * @param {string} root The checkout.
 * @param {string[]} args Arguments.
 * @param {string[]} [paths] Paths for --pathspec-from-file, NUL-separated.
 * @returns {{ok: boolean, stderr: string, stdout: string}} What it printed, and whether it exited 0.
 */
const git = (root, args, paths) => {
  const child = spawnSync(
    "git",
    [
      "--literal-pathspecs",
      ...args,
      ...(paths === undefined
        ? []
        : ["--pathspec-from-file=-", "--pathspec-file-nul"]),
    ],
    {
      cwd: root,
      encoding: "utf-8",
      input: paths === undefined ? "" : paths.map((p) => `${p}\0`).join(""),
      maxBuffer: 64 * 1024 * 1024,
    }
  );

  return {
    ok: child.status === 0,
    stderr: child.stderr ?? "",
    stdout: child.stdout ?? "",
  };
};

/**
 * Runs git and fails the staging when it fails.
 * @param {string} root The checkout.
 * @param {string[]} args Arguments.
 * @param {string[]} [paths] Paths for --pathspec-from-file.
 * @returns {string} What it printed.
 */
const gitOrFail = (root, args, paths) => {
  const result = git(root, args, paths);

  if (!result.ok) {
    throw new StageError([
      `git ${args[0]} failed in ${root}: ${result.stderr.trim().split("\n")[0] ?? ""}`,
    ]);
  }

  return result.stdout;
};

/**
 * @param {string} text NUL-separated output.
 * @returns {string[]} Its items.
 */
const nulList = (text) => text.split("\0").filter((item) => item !== "");

/**
 * Every file under a directory, as paths relative to `base`, sorted.
 * @param {string} base Where paths start.
 * @param {string} dir The directory, relative to base.
 * @returns {string[]} The files; nothing when the directory is missing.
 */
const filesUnder = (base, dir) => {
  /** @type {string[]} */
  const files = [];
  let entries = [];

  try {
    entries = fs.readdirSync(path.join(base, dir), { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") {
      return files;
    }

    throw error;
  }

  for (const entry of entries) {
    const file = dir === "" ? entry.name : `${dir}/${entry.name}`;

    if (entry.isDirectory()) {
      files.push(...filesUnder(base, file));
    } else {
      files.push(file);
    }
  }

  return files.toSorted();
};

/**
 * The real path of a directory, or of its nearest existing parent with the
 * rest appended, so a path not created yet is placed where it will be.
 * @param {string} dir The directory.
 * @returns {string} Where it is, links resolved.
 */
const realPlace = (dir) => {
  const absolute = path.resolve(dir);

  try {
    return fs.realpathSync(absolute);
  } catch {
    const parent = path.dirname(absolute);

    return parent === absolute
      ? absolute
      : path.join(realPlace(parent), path.basename(absolute));
  }
};

/**
 * @param {string} inner A path.
 * @param {string} outer A directory.
 * @returns {boolean} Whether the path is the directory or inside it.
 */
const isInside = (inner, outer) => {
  const relative = path.relative(outer, inner);

  return (
    relative === "" ||
    (!relative.startsWith(`..${path.sep}`) &&
      relative !== ".." &&
      !path.isAbsolute(relative))
  );
};

/**
 * @param {Capture} capture A pair.
 * @returns {string} How problems name it.
 */
const pairName = ({ appLanguage, folder, scene }) =>
  `${scene} in ${appLanguage} (${folder})`;

/**
 * @param {DecodedPng} a An image.
 * @param {DecodedPng} b Another.
 * @returns {boolean} Whether they have the same size and pixels.
 */
const samePixels = (a, b) =>
  a.width === b.width &&
  a.height === b.height &&
  Buffer.from(a.pixels.buffer, a.pixels.byteOffset, a.pixels.byteLength).equals(
    Buffer.from(b.pixels.buffer, b.pixels.byteOffset, b.pixels.byteLength)
  );

/**
 * How many pixels differ between two images of one size, and the box holding
 * them.
 * @param {DecodedPng} before The committed image.
 * @param {DecodedPng} after The run's.
 * @returns {Difference | null} The difference, unless the sizes differ.
 */
const differenceOf = (before, after) => {
  if (before.width !== after.width || before.height !== after.height) {
    return null;
  }

  let pixels = 0;
  let left = after.width;
  let top = after.height;
  let right = -1;
  let bottom = -1;

  for (let y = 0; y < after.height; y += 1) {
    for (let x = 0; x < after.width; x += 1) {
      const at = (y * after.width + x) * RGBA;

      if (
        before.pixels[at] !== after.pixels[at] ||
        before.pixels[at + 1] !== after.pixels[at + 1] ||
        before.pixels[at + 2] !== after.pixels[at + 2] ||
        before.pixels[at + 3] !== after.pixels[at + 3]
      ) {
        pixels += 1;
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      }
    }
  }

  return {
    box:
      pixels === 0
        ? null
        : {
            height: bottom - top + 1,
            width: right - left + 1,
            x: left,
            y: top,
          },
    pixels,
  };
};

/**
 * @param {string} file A PNG.
 * @returns {DecodedPng | null} It decoded, or null when it can't be.
 */
const decodeFile = (file) => {
  try {
    return decodePng(fs.readFileSync(file));
  } catch (error) {
    if (error instanceof PngError || error.code === "ENOENT") {
      return null;
    }

    throw error;
  }
};

/**
 * @param {unknown} value Parsed JSON.
 * @returns {unknown[]} Its items, or none when it isn't a list.
 */
const itemsOf = (value) => {
  /** @type {unknown[]} */
  const items = Array.isArray(value) ? value : [];

  return items;
};

/**
 * @param {unknown} value Parsed JSON.
 * @returns {StoredFile | null} A path with its sha256, when it's one.
 */
const storedFile = (value) => {
  if (!isObject(value)) {
    return null;
  }

  const file = textOf(value.path);
  const hash = textOf(value.sha256);

  return file !== undefined && hash !== undefined && SHA256.test(hash)
    ? { path: file, sha256: hash }
    : null;
};

/**
 * @param {unknown} value Parsed JSON.
 * @returns {RunCapture | null} A pair with its two files, when it's one.
 */
const pairEntry = (value) => {
  if (!isObject(value)) {
    return null;
  }

  const appLanguage = textOf(value.appLanguage);
  const folder = textOf(value.folder);
  const scene = textOf(value.scene);
  const bare = storedFile(value.bare);
  const framed = storedFile(value.framed);

  if (
    appLanguage === undefined ||
    folder === undefined ||
    scene === undefined ||
    bare === null ||
    framed === null
  ) {
    return null;
  }

  return { appLanguage, bare, folder, framed, scene };
};

/**
 * Reads the run's manifest.
 * @param {string} from The run's output.
 * @returns {{fields: Record<string, unknown>, text: string}} Its fields and text.
 */
const readManifest = (from) => {
  let text = "";

  try {
    text = fs.readFileSync(path.join(from, RUN_MANIFEST), "utf-8");
  } catch {
    throw new StageError([`--from: no ${RUN_MANIFEST} in ${from}`]);
  }

  /** @type {unknown} */
  let fields;

  try {
    fields = JSON.parse(text);
  } catch {
    throw new StageError([`${RUN_MANIFEST}: not JSON`]);
  }

  if (!isObject(fields)) {
    throw new StageError([`${RUN_MANIFEST}: not an object`]);
  }

  return { fields, text };
};

/**
 * The plan a successful run's selection gives, which must be the one the run
 * says it made.
 * @param {{fields: Record<string, unknown>, selection: Selection, tools: PlanTools}} options The manifest and the collection.
 * @returns {Plan} The run's plan.
 */
const runPlan = ({ fields, selection, tools }) => {
  if (fields.ok !== true) {
    const failures = itemsOf(fields.failures).length;

    throw new StageError([
      `${RUN_MANIFEST}: the run failed (${failures} pair${failures === 1 ? "" : "s"} not captured); a failed run is never staged`,
    ]);
  }

  const chosen = isObject(fields.selection) ? fields.selection : {};
  const scenes = textList(chosen.scenes) ?? [];
  const languages = textList(chosen.languages) ?? [];

  if (scenes.length === 0 || languages.length === 0) {
    throw new StageError([
      `${RUN_MANIFEST}: selection: not a list of Scenes and App languages`,
    ]);
  }

  const { plan, problems } = tools.planRun({
    languages: [languages.join(",")],
    scenes: [scenes.join(",")],
    selection,
  });

  if (plan === undefined) {
    throw new StageError(
      problems.map((problem) => `${RUN_MANIFEST}: selection: ${problem}`)
    );
  }

  if (fields.complete !== plan.complete) {
    throw new StageError([
      `${RUN_MANIFEST}: complete: says ${JSON.stringify(fields.complete)}, but its selection is ${plan.complete ? "" : "not "}the whole collection`,
    ]);
  }

  return plan;
};

/**
 * The run's pairs, which must be the plan's, captured, in its order.
 * @param {Record<string, unknown>} fields The manifest.
 * @param {Plan} plan The run's plan.
 * @returns {RunCapture[]} Each pair with its files' hashes.
 */
const runCaptures = (fields, plan) => {
  const entries = itemsOf(fields.captures);
  /** @type {string[]} */
  const problems = [];
  /** @type {RunCapture[]} */
  const captures = [];

  if (entries.length !== plan.captures.length) {
    problems.push(
      `${RUN_MANIFEST}: captures: ${entries.length} pairs for a selection of ${plan.captures.length}`
    );
  }

  for (const [index, planned] of plan.captures.entries()) {
    const value = entries[index];
    const entry = pairEntry(value);

    if (
      entry === null ||
      entry.scene !== planned.scene ||
      entry.appLanguage !== planned.appLanguage ||
      entry.folder !== planned.folder ||
      entry.bare.path !== planned.bare ||
      entry.framed.path !== planned.framed
    ) {
      problems.push(
        `${RUN_MANIFEST}: captures[${index}]: not ${pairName(planned)} as the plan names it`
      );
    } else if (isObject(value) && value.outcome !== "captured") {
      problems.push(
        `${RUN_MANIFEST}: captures[${index}]: ${pairName(planned)} wasn't captured`
      );
    } else {
      captures.push(entry);
    }
  }

  if (problems.length > 0) {
    throw new StageError(problems);
  }

  return captures;
};

/**
 * Reads the run's manifest and checks it states a successful run of a plan
 * the selection gives, pair by pair, in the plan's order.
 * @param {{from: string, selection: Selection, tools: PlanTools}} options The run output and the collection.
 * @returns {{captures: RunCapture[], plan: Plan, provenance: Provenance, text: string}} The run.
 */
const readRun = ({ from, selection, tools }) => {
  const { fields, text } = readManifest(from);
  const plan = runPlan({ fields, selection, tools });

  const { problems, provenance } = parseProvenance(
    fields.provenance,
    `${RUN_MANIFEST}: provenance`
  );

  if (provenance === undefined) {
    throw new StageError(problems);
  }

  return { captures: runCaptures(fields, plan), plan, provenance, text };
};

/**
 * @param {string} from The run's output.
 * @param {StoredFile} file One of its files.
 * @returns {string | null} What's wrong with it: missing, other bytes than the manifest hashed, or carrying anything besides its image.
 */
const runFileProblem = (from, file) => {
  let bytes;

  try {
    bytes = fs.readFileSync(path.join(from, file.path));
  } catch {
    return `${file.path}: missing`;
  }

  if (sha256(bytes) !== file.sha256) {
    return `${file.path}: not the bytes ${RUN_MANIFEST} hashed`;
  }

  try {
    const extra = pngChunkTypes(bytes).filter(
      (type) => !IMAGE_CHUNKS.has(type)
    );

    return extra.length > 0
      ? `${file.path}: carries ${[...new Set(extra)].join(", ")} besides its image`
      : null;
  } catch (error) {
    if (!(error instanceof PngError)) {
      throw error;
    }

    return `${file.path}: doesn't decode as a PNG: ${error.message}`;
  }
};

/**
 * @param {PairResult[]} results Checked pairs.
 * @returns {string[]} Every file's problems.
 */
const pairProblems = (results) =>
  results.flatMap((result) =>
    [result.bare, result.framed].flatMap((file) =>
      file.problems.map((problem) => `${file.path}: ${problem}`)
    )
  );

/**
 * Checks the run's files: exactly its manifest and its pairs, each the bytes
 * the manifest hashed, with no chunk but the image's, every pair passing the
 * pair check and no two pairs the same image.
 * @param {{captures: RunCapture[], from: string, plan: Plan, selection: Selection, tools: PlanTools}} options The run.
 */
const checkRunFiles = ({ captures, from, plan, selection, tools }) => {
  const expected = new Set([
    RUN_MANIFEST,
    ...captures.flatMap(({ bare, framed }) => [bare.path, framed.path]),
  ]);

  const problems = filesUnder(from, "")
    .filter(
      (file) => !(expected.has(file) || IGNORED.has(path.posix.basename(file)))
    )
    .map(
      (file) =>
        `${file}: unrequested; the run's output holds its manifest and requested pairs only`
    );

  for (const { bare, framed } of captures) {
    for (const file of [bare, framed]) {
      const problem = runFileProblem(from, file);

      if (problem !== null) {
        problems.push(problem);
      }
    }
  }

  if (problems.length > 0) {
    throw new StageError(problems);
  }

  const checked = pairProblems(
    tools.checkPairs({ plan, root: from, selection }).results
  );

  if (checked.length > 0) {
    throw new StageError(checked);
  }
};

/**
 * Reads the committed collection.json, when there is one.
 * @param {string} root The checkout.
 * @param {Set<string>} tracked The files the checkout tracks under it.
 * @returns {Collection | null} The record.
 */
const readCollection = (root, tracked) => {
  if (!tracked.has(COLLECTION_FILE)) {
    return null;
  }

  const malformed = new StageError([
    `${COLLECTION_FILE}: not a collection record`,
  ]);

  /** @type {unknown} */
  let value;

  try {
    value = JSON.parse(
      fs.readFileSync(path.join(root, COLLECTION_FILE), "utf-8")
    );
  } catch {
    throw malformed;
  }

  const previousCollection = isObject(value)
    ? textOf(value.previousCollection)
    : undefined;

  if (
    !isObject(value) ||
    !isObject(value.runs) ||
    previousCollection === undefined ||
    !COMMIT.test(previousCollection)
  ) {
    throw malformed;
  }

  /** @type {Record<string, Provenance>} */
  const runs = {};

  for (const [id, record] of Object.entries(value.runs)) {
    const { provenance } = parseProvenance(record, id);

    if (provenance === undefined) {
      throw malformed;
    }

    runs[id] = provenance;
  }

  const captures = itemsOf(value.captures).map((item) => {
    const entry = pairEntry(item);
    const run = isObject(item) ? textOf(item.run) : undefined;

    if (entry === null || run === undefined || runs[run] === undefined) {
      throw malformed;
    }

    return { ...entry, run };
  });

  return { captures, previousCollection, runs };
};

/**
 * The run id a provenance gets: the same provenance always the same id.
 * @param {Provenance} provenance The run's provenance.
 * @returns {string} Its id.
 */
const runId = ({ device, fixtures, media, sourceCommit, tools }) =>
  sha256(
    new TextEncoder().encode(
      JSON.stringify([
        device,
        fixtures,
        media,
        sourceCommit,
        Object.entries(tools).toSorted(([a], [b]) =>
          a < b ? -1 : Number(a > b)
        ),
      ])
    )
  ).slice(0, RUN_ID_LENGTH);

/**
 * The checkout's tracked screenshots, and what it is: the files must match
 * HEAD, and nothing may be staged already.
 * @param {string} root The checkout.
 * @returns {{baseCommit: string, tracked: Set<string>}} Its HEAD and tracked paths.
 */
const readCheckout = (root) => {
  const top = git(root, ["rev-parse", "--show-toplevel"]);

  if (!top.ok || realPlace(top.stdout.trim()) !== realPlace(root)) {
    throw new StageError([`--root: ${root} is not the top of a Git checkout`]);
  }

  const head = git(root, ["rev-parse", "--verify", "HEAD"]);

  if (!head.ok) {
    throw new StageError([`--root: ${root} has no commit to compare with`]);
  }

  if (!git(root, ["diff", "--cached", "--quiet"]).ok) {
    throw new StageError([
      "the Git index already holds staged changes; staging needs an empty one, so it stages exactly its own paths",
    ]);
  }

  const dirty = nulList(
    gitOrFail(root, [
      "status",
      "--porcelain=v1",
      "-z",
      "--untracked-files=all",
      "--",
      ...STAGED_ROOTS,
    ])
  ).filter((line) => !IGNORED.has(path.basename(line.slice(3))));

  if (dirty.length > 0) {
    throw new StageError([
      `the screenshots differ from HEAD (${dirty.length} path${dirty.length === 1 ? "" : "s"}, ${dirty[0]?.slice(3)} first); staging starts from HEAD`,
    ]);
  }

  return {
    baseCommit: head.stdout.trim(),
    tracked: new Set(
      nulList(gitOrFail(root, ["ls-files", "-z", "--", ...STAGED_ROOTS]))
    ),
  };
};

/**
 * Every protected file's hash: everything under marketing/screenshots/ but
 * the collection, and the site's exports.
 * @param {string} root The checkout.
 * @returns {Map<string, string>} Path → sha256.
 */
const protectedHashes = (root) => {
  /** @type {Map<string, string>} */
  const hashes = new Map();

  for (const dir of PROTECTED_DIRS) {
    for (const file of filesUnder(root, dir)) {
      if (
        !STAGED_ROOTS.some(
          (staged) => file === staged || file.startsWith(`${staged}/`)
        )
      ) {
        hashes.set(file, sha256(fs.readFileSync(path.join(root, file))));
      }
    }
  }

  return hashes;
};

/**
 * Compares each run pair with the checkout's: added when the checkout has
 * neither file, unchanged when both decode to the run's pixels, otherwise
 * changed.
 * @param {{from: string, plan: Plan, root: string, tracked: Set<string>}} options The run and the checkout.
 * @returns {{additions: ReportPair[], changes: ReportPair[], unchanged: ReportPair[]}} The pairs, by what happens to them.
 */
const comparePairs = ({ from, plan, root, tracked }) => {
  /** @type {{additions: ReportPair[], changes: ReportPair[], unchanged: ReportPair[]}} */
  const result = { additions: [], changes: [], unchanged: [] };

  for (const { appLanguage, bare, folder, framed, scene } of plan.captures) {
    /** @type {ReportPair} */
    const pair = { appLanguage, bare, folder, framed, scene };

    if (!(tracked.has(bare) || tracked.has(framed))) {
      result.additions.push(pair);
      continue;
    }

    const afterBare = decodeFile(path.join(from, bare));
    const afterFramed = decodeFile(path.join(from, framed));

    const beforeBare = tracked.has(bare)
      ? decodeFile(path.join(root, bare))
      : null;

    const beforeFramed = tracked.has(framed)
      ? decodeFile(path.join(root, framed))
      : null;

    if (afterBare === null || afterFramed === null) {
      throw new StageError([
        `${pairName(pair)}: the run's pair doesn't decode`,
      ]);
    }

    if (
      beforeBare !== null &&
      beforeFramed !== null &&
      samePixels(beforeBare, afterBare) &&
      samePixels(beforeFramed, afterFramed)
    ) {
      result.unchanged.push(pair);
      continue;
    }

    result.changes.push({
      ...pair,
      difference:
        beforeBare === null ? null : differenceOf(beforeBare, afterBare),
      framedDifference:
        beforeFramed === null ? null : differenceOf(beforeFramed, afterFramed),
    });
  }

  return result;
};

/**
 * The collection record after the staging: changed and added pairs with the
 * run's provenance, the others as they were, in the collection's order, with
 * only the runs some pair still comes from.
 * @param {{baseCommit: string, existing: Collection | null, full: Plan, provenance: Provenance, staged: Map<string, {bare: string, framed: string}>}} options The record before, the collection and what's staged.
 * @returns {Collection} The record.
 */
const nextCollection = ({ baseCommit, existing, full, provenance, staged }) => {
  const id = runId(provenance);

  const before = new Map(
    (existing?.captures ?? []).map((entry) => [entry.bare.path, entry])
  );

  /** @type {CollectionEntry[]} */
  const captures = [];

  for (const { appLanguage, bare, folder, framed, scene } of full.captures) {
    const hashes = staged.get(bare);
    const kept = before.get(bare);

    if (hashes !== undefined) {
      captures.push({
        appLanguage,
        bare: { path: bare, sha256: hashes.bare },
        folder,
        framed: { path: framed, sha256: hashes.framed },
        run: id,
        scene,
      });
    } else if (kept === undefined) {
      throw new StageError([
        `${COLLECTION_FILE}: has no entry for ${bare}, which the run leaves as it is`,
      ]);
    } else {
      captures.push(kept);
    }
  }

  const used = new Set(captures.map(({ run }) => run));

  /** @type {Record<string, Provenance>} */
  const runs = {};

  for (const key of [...used].toSorted()) {
    const record = key === id ? provenance : existing?.runs[key];

    if (record !== undefined) {
      runs[key] = record;
    }
  }

  return {
    captures,
    previousCollection: existing?.previousCollection ?? baseCommit,
    runs,
  };
};

/**
 * @param {string[]} paths Repository paths under the Bare or Framed folders.
 * @returns {string[]} One line per folder: `iphone/en-US`: its file names.
 */
const groupedPaths = (paths) => {
  /** @type {Map<string, string[]>} */
  const byFolder = new Map();

  for (const file of paths) {
    const folder = path.posix.dirname(file).slice(SCREENSHOTS_DIR.length + 1);
    byFolder.set(folder, [
      ...(byFolder.get(folder) ?? []),
      path.posix.basename(file, ".png"),
    ]);
  }

  return [...byFolder].map(
    ([folder, names]) => `- \`${folder}\`: ${names.join(", ")}`
  );
};

/**
 * @param {Difference | null | undefined} difference A changed image's difference.
 * @returns {string} Its pixels and box, for a table cell.
 */
const describeDifference = (difference) => {
  if (difference === null || difference === undefined) {
    return "new size, or none before";
  }

  if (difference.box === null) {
    return "none";
  }

  const { height, width, x, y } = difference.box;

  return `${difference.pixels} px in ${width}×${height} at (${x}, ${y})`;
};

/**
 * @param {string} mode `replacement` or `refresh`.
 * @param {string | null} previousCollection The commit an earlier replacement recorded.
 * @returns {string} What the staging is, for the report's heading.
 */
const headingFor = (mode, previousCollection) => {
  if (mode === "refresh") {
    return "refresh";
  }

  return previousCollection === null
    ? "the first complete replacement"
    : "a complete replacement";
};

/**
 * The review summary, as a pull request's body would show it.
 * @param {Record<string, unknown> & {additions: ReportPair[], baseCommit: string, changes: ReportPair[], mode: string, previousCollection: string | null, provenance: Provenance, removals: string[], unchanged: ReportPair[]}} report The report.
 * @returns {string} Markdown.
 */
const renderMarkdown = ({
  additions,
  baseCommit,
  changes,
  mode,
  previousCollection,
  provenance,
  removals,
  unchanged,
}) => {
  const tools = Object.entries(provenance.tools)
    .map(([name, version]) => `${name} ${version}`)
    .join(", ");

  const lines = [
    `# Marketing screenshots: ${headingFor(mode, previousCollection)}`,
    "",
    `Captured from \`${provenance.sourceCommit}\` on ${provenance.device}, with fixtures ${provenance.fixtures}, media ${provenance.media} and ${tools}. Compared with \`${baseCommit}\`.`,
    "",
    "| Pairs | Count |",
    "| --- | --- |",
    `| Changed | ${changes.length} |`,
    `| Added | ${additions.length} |`,
    `| Unchanged | ${unchanged.length} |`,
    `| Files removed | ${removals.length} |`,
    "",
  ];

  if (changes.length + additions.length + removals.length === 0) {
    lines.push("No image changed: nothing is staged.", "");

    return lines.join("\n");
  }

  if (mode === "replacement" && previousCollection === null) {
    lines.push(
      `The collection before this one stays in Git at \`${baseCommit}\` (\`collection.json\`'s \`previousCollection\`), with its manifest: \`git show ${baseCommit}:<path>\` reads any of its files, such as the Store listing compositor's inputs under \`marketing/screenshots/framed/\`.`,
      ""
    );
  }

  if (changes.length > 0) {
    lines.push(
      "## Changed",
      "",
      "The Files changed tab shows each image before and after. Each difference is how many pixels changed, and the box holding them.",
      "",
      "| Scene | App language | Folder | Bare | Framed |",
      "| --- | --- | --- | --- | --- |",
      ...changes.map(
        ({ appLanguage, difference, folder, framedDifference, scene }) =>
          `| ${scene} | ${appLanguage} | \`${folder}\` | ${describeDifference(difference)} | ${describeDifference(framedDifference)} |`
      ),
      ""
    );
  }

  if (additions.length > 0) {
    lines.push(
      "## Added",
      "",
      ...groupedPaths(additions.flatMap(({ bare, framed }) => [bare, framed])),
      ""
    );
  }

  if (removals.length > 0) {
    lines.push("## Removed", "", ...groupedPaths(removals), "");
  }

  return lines.join("\n");
};

/**
 * @param {string} dir The report directory.
 * @param {string} root The checkout.
 * @returns {string | null} What's wrong with it: inside the repository, or not empty.
 */
const reportProblem = (dir, root) => {
  if (isInside(realPlace(dir), realPlace(root))) {
    return `--report: ${dir} is inside the repository; review material is written outside it`;
  }

  try {
    if (fs.readdirSync(dir).length > 0) {
      return `--report: ${dir} is not empty`;
    }
  } catch (error) {
    if (error.code !== "ENOENT") {
      return `--report: ${dir} can't be read (${error.code ?? "unknown error"})`;
    }
  }

  return null;
};

/**
 * Puts the checkout's staged paths back as HEAD has them.
 * @param {string} root The checkout.
 * @param {Set<string>} tracked The paths HEAD has.
 * @param {string[]} touched Every path the staging wrote or removed.
 * @returns {string[]} The git commands that failed, leaving the checkout as it is.
 */
const rollBack = (root, tracked, touched) => {
  const inHead = touched.filter((file) => tracked.has(file));
  const added = touched.filter((file) => !tracked.has(file));
  /** @type {string[]} */
  const failures = [];

  if (
    inHead.length > 0 &&
    !git(root, ["restore", "--source=HEAD", "--staged", "--worktree"], inHead)
      .ok
  ) {
    failures.push("git restore");
  }

  if (
    added.length > 0 &&
    !git(root, ["rm", "-q", "--cached", "--ignore-unmatch"], added).ok
  ) {
    failures.push("git rm --cached");
  }

  for (const file of added) {
    fs.rmSync(path.join(root, file), { force: true });
  }

  return failures;
};

/**
 * Every Bare screenshot of the collection whose pixels another one has: a
 * refreshed pair that came out as an untouched one, as a screen left over
 * from another Scene or language would.
 * @param {string} root The checkout.
 * @param {Plan} full The whole collection.
 * @returns {string[]} The problems.
 */
const duplicateProblems = (root, full) => {
  /** @type {Map<string, string>} */
  const seen = new Map();
  /** @type {string[]} */
  const problems = [];

  for (const { bare } of full.captures) {
    const image = decodeFile(path.join(root, bare));

    if (image === null) {
      problems.push(`${bare}: missing or not a PNG`);
      continue;
    }

    const hash = sha256(image.pixels);
    const twin = seen.get(hash);

    if (twin === undefined) {
      seen.set(hash, bare);
    } else {
      problems.push(`${bare}: same pixels as ${twin}`);
    }
  }

  return problems;
};

/**
 * What's wrong with the staged checkout: a path staged that the staging
 * didn't change or one it changed but didn't stage, a protected file changed,
 * a file in the folders outside the collection, two pairs of the collection
 * the same image, or collection.json not hashing its files. Every pair the
 * run brought passed the pair check already, and every other one is as HEAD
 * has it.
 * @param {{expected: Set<string>, full: Plan, protectedBefore: Map<string, string>, root: string, selection: Selection, tools: PlanTools}} options The staging.
 * @returns {string[]} The problems.
 */
const stagedProblems = ({
  expected,
  full,
  protectedBefore,
  root,
  selection,
  tools,
}) => {
  const staged = new Set(
    nulList(
      gitOrFail(root, ["diff", "--cached", "--no-renames", "--name-only", "-z"])
    )
  );

  const problems = [
    ...[...staged].flatMap((file) =>
      expected.has(file)
        ? []
        : [`${file}: staged, but the staging didn't change it`]
    ),
    ...[...expected].flatMap((file) =>
      staged.has(file) ? [] : [`${file}: changed, but not staged`]
    ),
  ];

  const protectedAfter = protectedHashes(root);

  for (const [file, hash] of protectedBefore) {
    if (protectedAfter.get(file) !== hash) {
      problems.push(`${file}: protected, but changed`);
    }
  }

  problems.push(
    ...tools.extraProblems(selection, root),
    ...duplicateProblems(root, full)
  );

  const record = readCollection(root, new Set([COLLECTION_FILE]));

  for (const { bare, framed } of record?.captures ?? []) {
    for (const file of [bare, framed]) {
      if (sha256(fs.readFileSync(path.join(root, file.path))) !== file.sha256) {
        problems.push(`${COLLECTION_FILE}: ${file.path}: not its hash`);
      }
    }
  }

  return problems;
};

/**
 * Applies the changes and stages them, then checks the result (see
 * stagedProblems), then runs `finish`, the report's writing. Anything wrong,
 * the report failing to write included, is put back as HEAD has it.
 * @param {{collectionText: string | null, finish: () => void, from: string, full: Plan, removals: string[], root: string, selection: Selection, tools: PlanTools, tracked: Set<string>, writes: string[]}} options What to stage.
 */
const applyAndStage = ({
  collectionText,
  finish,
  from,
  full,
  removals,
  root,
  selection,
  tools,
  tracked,
  writes,
}) => {
  const protectedBefore = protectedHashes(root);

  const written = [
    ...writes,
    ...(collectionText === null ? [] : [COLLECTION_FILE]),
  ];

  const touched = [...written, ...removals];

  try {
    for (const file of writes) {
      writeAtomically(
        path.join(root, file),
        fs.readFileSync(path.join(from, file))
      );
    }

    if (collectionText !== null) {
      writeText(path.join(root, COLLECTION_FILE), collectionText);
    }

    if (removals.length > 0) {
      gitOrFail(root, ["rm", "-q"], removals);
    }

    if (written.length > 0) {
      gitOrFail(root, ["add"], written);
    }

    const problems = stagedProblems({
      expected: new Set(touched),
      full,
      protectedBefore,
      root,
      selection,
      tools,
    });

    if (problems.length > 0) {
      throw new StageError(problems);
    }

    finish();
  } catch (error) {
    const failures = rollBack(root, tracked, touched);

    if (failures.length > 0) {
      throw new StageError([
        ...(error instanceof StageError ? error.problems : [String(error)]),
        `putting the checkout back failed (${failures.join(", ")}): check \`git status\` before staging again`,
      ]);
    }

    throw error;
  }
};

/**
 * Checks the run and its output and report directories, before anything in
 * the checkout is written.
 * @param {{env: NodeJS.ProcessEnv, from: string, report: string, root: string, selection: Selection, tools: PlanTools}} options The staging.
 * @returns {{captures: RunCapture[], plan: Plan, provenance: Provenance}} The checked run.
 */
const checkedRun = ({ env, from, report, root, selection, tools }) => {
  const reportIssue = reportProblem(report, root);

  if (reportIssue !== null) {
    throw new StageError([reportIssue]);
  }

  if (isInside(realPlace(from), realPlace(root))) {
    throw new StageError([
      `--from: ${from} is inside the repository; a run's output is read from outside it`,
    ]);
  }

  const { captures, plan, provenance, text } = readRun({
    from,
    selection,
    tools,
  });

  if (holdsPrivate(text, privateValues(env))) {
    throw new StageError([
      `${RUN_MANIFEST}: holds the value of a private SCREENSHOTS_* variable`,
    ]);
  }

  checkRunFiles({ captures, from, plan, selection, tools });

  return { captures, plan, provenance };
};

/**
 * What the checkout holds, and which case the staging is: the first complete
 * replacement while it doesn't hold exactly the collection, a refresh once it
 * does, or once the run's own pairs are all it's missing.
 * @param {{checkout: {baseCommit: string, tracked: Set<string>}, plan: Plan, root: string, selection: Selection, tools: PlanTools}} options The run's plan, the checkout as readCheckout read it and the collection.
 * @returns {{baseCommit: string, existing: Collection | null, full: Plan, removals: string[], replaces: boolean, tracked: Set<string>}} The checkout, and whether the run replaces the collection.
 */
const readTarget = ({ checkout, plan, root, selection, tools }) => {
  const { baseCommit, tracked } = checkout;
  const { plan: full } = tools.planRun({ selection });

  if (full === undefined) {
    throw new StageError(["the collection has no plan"]);
  }

  const collectionPaths = new Set(
    full.captures.flatMap(({ bare, framed }) => [bare, framed])
  );

  const images = [...tracked].filter((file) => file !== COLLECTION_FILE);
  const removals = images.filter((file) => !collectionPaths.has(file));
  const missing = [...collectionPaths].filter((file) => !tracked.has(file));
  const existing = readCollection(root, tracked);

  const brought = new Set(
    plan.captures.flatMap(({ bare, framed }) => [bare, framed])
  );

  // A Scene or App language just added to the selection: its first run adds
  // its pairs to the recorded collection.
  const addsMissing =
    existing !== null && missing.every((file) => brought.has(file));

  const holdsCollection =
    removals.length === 0 && (missing.length === 0 || addsMissing);

  if (!(holdsCollection || plan.complete)) {
    throw new StageError([
      `the checkout doesn't hold the complete collection yet (${removals.length} tracked files outside it, ${missing.length} of its files missing): only a complete run of every Scene in every App language replaces it, or one bringing every missing file adds to it`,
    ]);
  }

  if (holdsCollection && existing === null) {
    throw new StageError([
      `the checkout holds the collection but no ${COLLECTION_FILE}`,
    ]);
  }

  return {
    baseCommit,
    existing,
    full,
    removals,
    replaces: !holdsCollection,
    tracked,
  };
};

/**
 * The collection record's new text, or null when it stays as it is.
 * @param {{captures: RunCapture[], provenance: Provenance, root: string, stagedPairs: ReportPair[], target: ReturnType<typeof readTarget>}} options The run, what it changes and the checkout.
 * @returns {string | null} The text.
 */
const collectionTextFor = ({
  captures,
  provenance,
  root,
  stagedPairs,
  target,
}) => {
  if (stagedPairs.length + target.removals.length === 0) {
    return null;
  }

  const changedPaths = new Set(stagedPairs.map(({ bare }) => bare));

  const staged = new Map(
    captures
      .filter(({ bare }) => changedPaths.has(bare.path))
      .map(({ bare, framed }) => [
        bare.path,
        { bare: bare.sha256, framed: framed.sha256 },
      ])
  );

  const text = `${JSON.stringify(
    nextCollection({
      baseCommit: target.baseCommit,
      existing: target.existing,
      full: target.full,
      provenance,
      staged,
    }),
    null,
    2
  )}\n`;

  const before = target.tracked.has(COLLECTION_FILE)
    ? fs.readFileSync(path.join(root, COLLECTION_FILE), "utf-8")
    : null;

  return text === before ? null : text;
};

/**
 * Stages a capture run in a checkout: checks the run, works out what changes,
 * stages exactly that and writes the review material.
 * @param {{env: NodeJS.ProcessEnv, from: string, report: string, root: string, selection: Selection, tools: PlanTools}} options The run, where the report goes, the checkout and the collection.
 * @returns {number} The exit code: 0 when it staged the run or found nothing to stage.
 */
export const stageRun = (options) => {
  const { env, from, report, root, selection, tools } = options;

  try {
    const checkout = readCheckout(root);
    const { captures, plan, provenance } = checkedRun(options);
    const target = readTarget({ checkout, plan, root, selection, tools });

    const { additions, changes, unchanged } = comparePairs({
      from,
      plan,
      root,
      tracked: target.tracked,
    });

    const stagedPairs = [...changes, ...additions];

    // A changed pair's file whose bytes HEAD already holds is left alone: a
    // Bare change only the frame hides, or a new frame over the same Bare,
    // changes one file of the pair, and Git stages only that one.
    const writes = stagedPairs.flatMap(({ bare, framed }) =>
      [bare, framed].filter(
        (file) =>
          !(
            target.tracked.has(file) &&
            fs
              .readFileSync(path.join(from, file))
              .equals(fs.readFileSync(path.join(root, file)))
          )
      )
    );

    const collectionText = collectionTextFor({
      captures,
      provenance,
      root,
      stagedPairs,
      target,
    });

    const staged = [
      ...writes,
      ...(collectionText === null ? [] : [COLLECTION_FILE]),
      ...target.removals,
    ].toSorted();

    const reportRecord = {
      additions,
      baseCommit: target.baseCommit,
      changed: staged.length > 0,
      changes,
      complete: plan.complete,
      mode: target.replaces ? "replacement" : "refresh",
      previousCollection: target.existing?.previousCollection ?? null,
      provenance,
      removals: target.removals,
      selection: {
        languages: plan.languages.map(({ appLanguage }) => appLanguage),
        scenes: plan.scenes.map(({ id }) => id),
      },
      staged,
      unchanged,
    };

    const reportJson = `${JSON.stringify(reportRecord, null, 2)}\n`;
    const reportMarkdown = `${renderMarkdown(reportRecord)}\n`;

    if (
      [reportJson, reportMarkdown, collectionText ?? ""].some((text) =>
        holdsPrivate(text, privateValues(env))
      )
    ) {
      throw new StageError([
        "refusing to stage: the record or the report would hold the value of a private SCREENSHOTS_* variable",
      ]);
    }

    const writeReport = () => {
      writeText(path.join(report, REPORT_JSON), reportJson);
      writeText(path.join(report, REPORT_MARKDOWN), reportMarkdown);
    };

    if (staged.length > 0) {
      applyAndStage({
        collectionText,
        finish: writeReport,
        from,
        full: target.full,
        removals: target.removals,
        root,
        selection,
        tools,
        tracked: target.tracked,
        writes,
      });
    } else {
      writeReport();
    }

    console.log(
      JSON.stringify(
        {
          changed: reportRecord.changed,
          counts: {
            added: additions.length,
            changed: changes.length,
            removed: target.removals.length,
            unchanged: unchanged.length,
          },
          mode: reportRecord.mode,
          staged: staged.length,
        },
        null,
        2
      )
    );

    return 0;
  } catch (error) {
    if (!(error instanceof StageError)) {
      throw error;
    }

    // A problem names files of the run's output, so it's screened like
    // everything else the staging writes.
    const secrets = privateValues(env);

    for (const problem of error.problems) {
      console.error(
        holdsPrivate(problem, secrets)
          ? "a problem naming a private SCREENSHOTS_* value (not shown)"
          : problem
      );
    }

    console.error("nothing staged");

    return 1;
  }
};
