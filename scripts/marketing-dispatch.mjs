/// <reference types="node" />

// The first step of the Generate marketing screenshots workflow
// (.github/workflows/marketing-screenshots.yml; project "Automate localized
// iPhone marketing screenshots", ADR 0031), run before anything private:
//
//   node scripts/marketing-dispatch.mjs --ref <git ref> [--scenes a,b]
//        [--languages x,y] [--root <checkout>]
//
// A filter of `all` (the workflow's choice inputs' default) or blank means
// every value of it.
//
// - Refuses any ref but main's (`refs/heads/main`): the workflow's private
//   inputs (the Library token, the athlete's email) are main's alone.
// - Checks the selection through the run plan (marketing-screenshots.mjs
//   plan), which refuses an unknown, misspelled, repeated or empty selector.
// - Refuses a filtered run while the checkout doesn't hold exactly the
//   collection yet: only a complete run of every Scene in every App language
//   replaces the November captures (the rule `stage` applies, checked here so
//   a run that could never be staged doesn't spend hours on a Mac first).
//   Except one that adds every pair the collection is missing, with nothing
//   to replace: a new Scene's first run, or a new App language's.
//
// On success it prints `key=value` lines for $GITHUB_OUTPUT: the selection
// as the plan resolved it (`scenes`, `languages`: comma-separated, every
// value of a blank filter), `matrix` (the same languages as JSON), `complete`,
// `pairs` and `replacement` (whether the run would be the first complete
// replacement). Every problem goes to stderr, and it exits 1.
//
// Node built-ins only: the scripts' CI job runs with no install.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { isObject, textOf } from "./marketing-files.mjs";

const PLAN_SCRIPT = fileURLToPath(
  new URL("marketing-screenshots.mjs", import.meta.url)
);

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));

/** The one ref the workflow runs on. */
export const MAIN_REF = "refs/heads/main";

/** The choice inputs' value for every Scene or every App language. */
export const ALL = "all";

/**
 * @param {string} filter A filter as dispatched.
 * @returns {string} It as the run plan takes it: blank for every value.
 */
const planFilter = (filter) => (filter.trim() === ALL ? "" : filter);

const IMAGE_DIRS = [
  "marketing/screenshots/iphone",
  "marketing/screenshots/framed",
];

const USAGE =
  "Usage: node scripts/marketing-dispatch.mjs --ref <git ref> [--scenes a,b] [--languages x,y] [--root <checkout>]";

/**
 * @typedef {{bare: string, framed: string}} PlannedPair
 * @typedef {{appLanguage: string}} PlannedLanguage
 * @typedef {{id: string}} PlannedScene
 * @typedef {{captures: PlannedPair[], complete: boolean, languages: PlannedLanguage[], scenes: PlannedScene[]}} RunPlan
 * @typedef {{complete: boolean, languages: string[], pairs: number, replacement: boolean, scenes: string[]}} Dispatch
 */

/**
 * The text fields an output's list items must have, each item read as them.
 * @param {unknown} value A list, maybe.
 * @param {string[]} keys The text fields each item must have.
 * @returns {Record<string, string>[] | undefined} The items, when each has them.
 */
const itemsWith = (value, keys) => {
  if (!Array.isArray(value)) {
    return;
  }

  /** @type {Record<string, string>[]} */
  const items = [];

  for (const item of /** @type {unknown[]} */ (value)) {
    /** @type {Record<string, string>} */
    const read = {};

    for (const key of keys) {
      const text = isObject(item) ? textOf(item[key]) : undefined;

      if (text === undefined) {
        return;
      }

      read[key] = text;
    }

    items.push(read);
  }

  return items;
};

/**
 * The fields of the plan's output this script reads.
 * @param {unknown} value The plan's parsed output.
 * @returns {RunPlan | undefined} The plan, when it's one.
 */
const readPlan = (value) => {
  if (
    !isObject(value) ||
    (value.complete !== true && value.complete !== false)
  ) {
    return;
  }

  const captures = itemsWith(value.captures, ["bare", "framed"]);
  const languages = itemsWith(value.languages, ["appLanguage"]);
  const scenes = itemsWith(value.scenes, ["id"]);

  if (
    captures === undefined ||
    languages === undefined ||
    scenes === undefined
  ) {
    return;
  }

  return {
    captures: captures.map(({ bare, framed }) => ({
      bare: bare ?? "",
      framed: framed ?? "",
    })),
    complete: value.complete,
    languages: languages.map(({ appLanguage }) => ({
      appLanguage: appLanguage ?? "",
    })),
    scenes: scenes.map(({ id }) => ({ id: id ?? "" })),
  };
};

/**
 * The run plan for a selection, or what's wrong with it.
 * @param {string[]} args The plan's filter arguments.
 * @param {string} root The checkout.
 * @returns {{plan?: RunPlan, problems: string[]}} The plan, or the problems.
 */
const planFor = (args, root) => {
  const result = spawnSync(
    process.execPath,
    [
      PLAN_SCRIPT,
      "plan",
      ...args,
      "--config",
      path.join(root, "marketing/screenshots/selection.json"),
    ],
    { encoding: "utf-8" }
  );

  if (result.status !== 0) {
    return {
      problems: (result.stderr || "the run plan failed").trim().split("\n"),
    };
  }

  /** @type {unknown} */
  let printed;

  try {
    printed = JSON.parse(result.stdout);
  } catch {
    return { problems: ["the run plan: not JSON"] };
  }

  const plan = readPlan(printed);

  return plan === undefined
    ? { problems: ["the run plan: not a run plan"] }
    : { plan, problems: [] };
};

/**
 * The Bare and Framed screenshots the checkout tracks.
 * @param {string} root The checkout.
 * @returns {{files?: string[], problems: string[]}} Its tracked images.
 */
const trackedImages = (root) => {
  const result = spawnSync(
    "git",
    ["-C", root, "ls-files", "-z", "--", ...IMAGE_DIRS],
    {
      encoding: "utf-8",
    }
  );

  if (result.status !== 0) {
    return { problems: [`${root}: not a git checkout`] };
  }

  return { files: result.stdout.split("\0").filter(Boolean), problems: [] };
};

/**
 * Checks a dispatch: the ref, the selection and the first-replacement rule.
 * @param {{languages?: string, ref: string, root?: string, scenes?: string}} options The dispatch.
 * @returns {{dispatch?: Dispatch, problems: string[]}} The resolved selection, or every problem.
 */
export const checkDispatch = ({
  languages = "",
  ref,
  root = REPO_ROOT,
  scenes = "",
}) => {
  if (ref !== MAIN_REF) {
    return {
      problems: [
        `refusing ${JSON.stringify(ref)}: Generate marketing screenshots runs on main only (${MAIN_REF})`,
      ],
    };
  }

  const chosen = planFor(
    ["--scenes", planFilter(scenes), "--languages", planFilter(languages)],
    root
  );

  const full = planFor([], root);
  const tracked = trackedImages(root);

  const problems = [...chosen.problems, ...full.problems, ...tracked.problems];

  if (
    chosen.plan === undefined ||
    full.plan === undefined ||
    tracked.files === undefined
  ) {
    return { problems };
  }

  const collection = new Set(
    full.plan.captures.flatMap(({ bare, framed }) => [bare, framed])
  );

  const files = new Set(tracked.files);

  // Once the run's own pairs are in: nothing missing beyond them, and
  // nothing tracked that the collection hasn't got. A checkout holding none
  // of the collection has nothing to add to.
  const chosenFiles = new Set(
    chosen.plan.captures.flatMap(({ bare, framed }) => [bare, framed])
  );

  const holdsCollection =
    files.size > 0 &&
    [...files].every((file) => collection.has(file)) &&
    [...collection].every((file) => files.has(file) || chosenFiles.has(file));

  if (!(holdsCollection || chosen.plan.complete)) {
    return {
      problems: [
        `the checkout doesn't hold the complete collection yet: the first run replaces it and must capture every Scene in every App language (leave both inputs on all), or at least every pair the collection is missing, not ${chosen.plan.captures.length} of ${full.plan.captures.length} pairs`,
      ],
    };
  }

  return {
    dispatch: {
      complete: chosen.plan.complete,
      languages: chosen.plan.languages.map(({ appLanguage }) => appLanguage),
      pairs: chosen.plan.captures.length,
      replacement: !holdsCollection,
      scenes: chosen.plan.scenes.map(({ id }) => id),
    },
    problems: [],
  };
};

/**
 * @param {Dispatch} dispatch A checked dispatch.
 * @returns {string} Its `key=value` lines.
 */
export const outputLines = (dispatch) =>
  [
    `scenes=${dispatch.scenes.join(",")}`,
    `languages=${dispatch.languages.join(",")}`,
    `matrix=${JSON.stringify(dispatch.languages)}`,
    `complete=${dispatch.complete}`,
    `pairs=${dispatch.pairs}`,
    `replacement=${dispatch.replacement}`,
  ].join("\n");

/**
 * @param {string[]} args Command arguments.
 * @returns {number} The exit code.
 */
const main = (args) => {
  /** @type {{languages?: string, ref?: string, root?: string, scenes?: string}} */
  let values;

  try {
    ({ values } = parseArgs({
      args,
      options: {
        languages: { type: "string" },
        ref: { type: "string" },
        root: { type: "string" },
        scenes: { type: "string" },
      },
    }));
  } catch {
    console.error(USAGE);

    return 2;
  }

  if (values.ref === undefined) {
    console.error(USAGE);

    return 2;
  }

  const { dispatch, problems } = checkDispatch({ ...values, ref: values.ref });

  if (dispatch === undefined) {
    for (const problem of new Set(problems)) {
      console.error(problem);
    }

    return 1;
  }

  console.log(outputLines(dispatch));

  return 0;
};

if (process.argv[1] === import.meta.filename) {
  process.exitCode = main(process.argv.slice(2));
}
