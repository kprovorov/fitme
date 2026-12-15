/// <reference types="node" />
/// <reference lib="es2023.array" />

// The marketing screenshots' run plan: which Scenes in which App languages a
// capture run makes, and where each Bare screenshot and Framed screenshot
// goes. The Scenes and each App language's folder and Listing locale live in
// marketing/screenshots/selection.json; the App languages themselves are
// Fitme's own list (@fitme/core), so a new one without a mapping fails here.
// No simulator, secret or network.
//
// Usage: node scripts/marketing-screenshots.mjs plan [--scenes a,b]
//        [--languages x,y] [--config file]
//        Prints the plan as JSON; writes nothing. An omitted or blank filter
//        means all of its values; both select their cross product, in the
//        full plan's order.
//        node scripts/marketing-screenshots.mjs frame [filters] [--root dir]
//        Builds each planned Framed screenshot from its Bare screenshot
//        (scripts/marketing-frame.mjs), refusing any Bare screenshot that
//        isn't a 1206×2622 opaque portrait PNG; prints each pair as JSON.
//        node scripts/marketing-screenshots.mjs check [filters] [--root dir]
//        Checks that the screenshot folders hold exactly the planned pairs,
//        each Framed screenshot matching its Bare one; prints each pair with
//        its hashes and problems as JSON, and exits 1 on any problem.
//        --root is where marketing/screenshots/ is, the checkout by default.
//        node scripts/marketing-screenshots.mjs run [filters] --out dir
//        --provenance file [--attempt-timeout seconds] -- command [args...]
//        Runs each planned pair through the one-attempt command
//        (scripts/marketing-run.mjs has its contract), retrying a failed pair
//        twice, and writes the pairs that passed and manifest.json to --out;
//        exits 1 unless every pair was captured.
//        node scripts/marketing-screenshots.mjs combine [filters] --from dir --out dir
//        Joins the selected language artifacts for GITHUB_SHA into one
//        run. Stage validates its files before delivery.
//        node scripts/marketing-screenshots.mjs stage --from dir --report dir
//        [--config file] [--root dir]
//        Checks a run's output again (scripts/marketing-stage.mjs), applies it
//        to the checkout's collection and stages exactly the paths it
//        changes, writing review material to --report, outside the
//        repository; stages nothing when no pixel changed.
//
// It imports @fitme/core's source by path, not by package name: the scripts'
// CI job runs with no install (Node strips the types itself).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  appLanguages,
  resolveAppLanguage,
} from "../packages/core/src/models.ts";
import { combineRuns } from "./marketing-combine.mjs";
import { sha256, textOf, writeAtomically } from "./marketing-files.mjs";
import {
  bareProblems,
  comparePair,
  FRAMED_HEIGHT,
  FRAMED_WIDTH,
  frameScreenshot,
  screenHash,
  sizeProblem,
} from "./marketing-frame.mjs";
import {
  DEFAULT_ATTEMPT_TIMEOUT_SECONDS,
  prepareOut,
  readProvenance,
  runCaptures,
} from "./marketing-run.mjs";
import { stageRun } from "./marketing-stage.mjs";
import { decodePng, encodePng, PngError } from "./png-pixels.mjs";

/**
 * @typedef {{description: string, exerciseSlug?: string, id: string}} Scene
 * @typedef {{appLanguage: string, deviceLanguage: string, folder: string, listingLocale: string, region: string}} Language
 * @typedef {{languages: Language[], scenes: Scene[]}} Selection
 * @typedef {{appLanguage: string, bare: string, folder: string, framed: string, scene: string}} Capture
 * @typedef {{captures: Capture[], complete: boolean, languages: Language[], scenes: Scene[]}} Plan
 * @typedef {{file: string, label: string}} ConfigFile
 * @typedef {{path: string, problems: string[], sha256: string | null}} FileResult
 * @typedef {{appLanguage: string, bare: FileResult, folder: string, framed: FileResult, ok: boolean, scene: string}} PairResult
 * @typedef {import("./png-pixels.mjs").DecodedPng} DecodedPng
 */

const DEFAULT_CONFIG = "marketing/screenshots/selection.json";

const DEFAULT_CONFIG_FILE = fileURLToPath(
  new URL(`../${DEFAULT_CONFIG}`, import.meta.url)
);

// The Listing locales a folder may map to: the Store listing's own.
const STORE_CONFIG = "apps/mobile/store.config.json";

const STORE_CONFIG_FILE = fileURLToPath(
  new URL(`../${STORE_CONFIG}`, import.meta.url)
);

// Where the outputs go, repo-relative: <dir>/<folder>/<Scene id>.png.
const BARE_DIR = "marketing/screenshots/iphone";
const FRAMED_DIR = "marketing/screenshots/framed";

// The checkout, where marketing/screenshots/ is unless --root says otherwise.
const DEFAULT_ROOT = fileURLToPath(new URL("..", import.meta.url));

// Finder litters every folder it opens with .DS_Store (git-ignored).
const IGNORED = new Set([".DS_Store"]);

const USAGE = [
  "Usage: node scripts/marketing-screenshots.mjs plan [--scenes a,b] [--languages x,y] [--config file]",
  "       node scripts/marketing-screenshots.mjs frame [--scenes a,b] [--languages x,y] [--config file] [--root dir]",
  "       node scripts/marketing-screenshots.mjs check [--scenes a,b] [--languages x,y] [--config file] [--root dir]",
  "       node scripts/marketing-screenshots.mjs run [--scenes a,b] [--languages x,y] [--config file] --out dir --provenance file [--attempt-timeout seconds] -- command [args...]",
  "       node scripts/marketing-screenshots.mjs combine --from dir --out dir [--scenes a,b] [--languages x,y] [--config file]",
  "       node scripts/marketing-screenshots.mjs stage --from dir --report dir [--config file] [--root dir]",
].join("\n");

const COMMANDS = new Set(["check", "combine", "frame", "plan", "run", "stage"]);

// An attempt timeout, in whole seconds.
const SECONDS = /^[1-9]\d{0,5}$/u;

// A Scene id is its filename, and an Exercise slug is the Library's.
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

// A device language with its region (and a script where the App language
// needs one): the folder name and the iOS language the capture launches in.
const FOLDER =
  /^(?<language>[a-z]{2,3})(?:-(?<script>[A-Z][a-z]{3}))?-(?<region>[A-Z]{2})$/u;

const SCENE_KEYS = new Set(["description", "exerciseSlug", "id"]);
const LANGUAGE_KEYS = new Set(["folder", "listingLocale"]);
const CONFIG_KEYS = new Set(["languages", "scenes"]);

const EXPECTED_ENTRY =
  '{ "folder": "<language>-<REGION>", "listingLocale": "<Listing locale>" }';

// JSON values are read through these three (textOf is shared), so the rest
// of the file works with text, fields and lists rather than whatever the file
// held.
/**
 * @param {unknown} value Parsed JSON value.
 * @returns {Map<string, unknown> | null} An object's fields, in their order.
 */
const fieldsOf = (value) => {
  if (!(value instanceof Object) || Array.isArray(value)) {
    return null;
  }

  /** @type {Map<string, unknown>} */
  const fields = new Map();

  for (const [key, field] of Object.entries(value)) {
    fields.set(key, field);
  }

  return fields;
};

/**
 * @param {unknown} value Parsed JSON value.
 * @returns {unknown[] | null} A list's items.
 */
const itemsOf = (value) => {
  if (!Array.isArray(value)) {
    return null;
  }

  /** @type {unknown[]} */
  const items = [];

  for (const index of value.keys()) {
    items.push(value[index]);
  }

  return items;
};

/**
 * @param {string} file File to read.
 * @param {string} label The name problems give it.
 * @param {string[]} problems Collects what's wrong.
 * @returns {unknown} The parsed JSON, or undefined with a problem.
 */
const readJson = (file, label, problems) => {
  let text = "";

  try {
    text = fs.readFileSync(file, "utf-8");
  } catch {
    problems.push(`${label}: can't read it`);

    return;
  }

  try {
    /** @type {unknown} */
    const value = JSON.parse(text);

    return value;
  } catch {
    problems.push(`${label}: not JSON`);
  }
};

/**
 * @param {Map<string, unknown>} fields Fields whose keys to check.
 * @param {Set<string>} allowed The keys they may have.
 * @param {string} where Problem prefix.
 * @param {string[]} problems Collects what's wrong.
 */
const checkKeys = (fields, allowed, where, problems) => {
  for (const key of fields.keys()) {
    if (!allowed.has(key)) {
      problems.push(`${where}${key}: unknown key`);
    }
  }
};

/**
 * @param {unknown} value One entry of the config's `scenes`.
 * @param {string} where Problem prefix.
 * @param {Set<string>} ids The Scene ids before it.
 * @param {string[]} problems Collects what's wrong.
 * @returns {Scene | null} The Scene, when it's one.
 */
const readScene = (value, where, ids, problems) => {
  const fields = fieldsOf(value);

  if (fields === null) {
    problems.push(`${where}: not a Scene`);

    return null;
  }

  checkKeys(fields, SCENE_KEYS, `${where}.`, problems);
  const id = textOf(fields.get("id"));
  const description = textOf(fields.get("description"));
  const exerciseSlug = textOf(fields.get("exerciseSlug"));

  if (id === undefined || !KEBAB.test(id)) {
    problems.push(
      `${where}.id: ${JSON.stringify(fields.get("id"))} is not a kebab-case id`
    );
  } else if (ids.has(id)) {
    problems.push(`${where}.id: "${id}" listed twice`);
  }

  if (description === undefined || description.trim() === "") {
    problems.push(`${where}.description: not a description`);
  }

  if (
    fields.has("exerciseSlug") &&
    (exerciseSlug === undefined || !KEBAB.test(exerciseSlug))
  ) {
    problems.push(
      `${where}.exerciseSlug: ${JSON.stringify(fields.get("exerciseSlug"))} is not an Exercise slug`
    );
  }

  if (id === undefined || description === undefined) {
    return null;
  }

  ids.add(id);

  /** @type {Scene} */
  const scene = { description, id };

  if (exerciseSlug !== undefined) {
    scene.exerciseSlug = exerciseSlug;
  }

  return scene;
};

/**
 * @param {unknown} value The config's `scenes`.
 * @param {string} label Config label.
 * @param {string[]} problems Collects what's wrong.
 * @returns {Scene[]} The Scenes, in their order.
 */
const readScenes = (value, label, problems) => {
  const items = itemsOf(value);

  if (items === null || items.length === 0) {
    problems.push(`${label}: scenes: not a list of Scenes`);

    return [];
  }

  /** @type {Set<string>} */
  const ids = new Set();

  return items.flatMap((item, index) => {
    const scene = readScene(item, `${label}: scenes[${index}]`, ids, problems);

    return scene === null ? [] : [scene];
  });
};

/**
 * @param {Map<string, string[]>} users Value → the App languages using it.
 * @param {string} what What the value is, for the problem.
 * @param {string} label Config label.
 * @param {string[]} problems Collects what's wrong.
 */
const checkShared = (users, what, label, problems) => {
  for (const [value, languages] of users) {
    if (languages.length > 1) {
      problems.push(
        `${label}: languages: ${what} "${value}" used by ${languages.join(" and ")}`
      );
    }
  }
};

/**
 * @param {Map<string, string[]>} users Value → the App languages using it.
 * @param {string} value Folder or Listing locale.
 * @param {string} appLanguage The App language using it.
 */
const addUser = (users, value, appLanguage) => {
  users.set(value, [...(users.get(value) ?? []), appLanguage]);
};

/**
 * One App language's mapping: its folder, which must be a device language
 * with a region that iOS resolves to this App language, and its Listing
 * locale, which must be the Store listing's.
 * @param {{appLanguage: string, listingLocales: Set<string>, value: unknown, where: string}} entry The mapping.
 * @param {string[]} problems Collects what's wrong.
 * @returns {Language | null} The App language, when it's mapped.
 */
const readLanguage = (
  { appLanguage, listingLocales, value, where },
  problems
) => {
  const fields = fieldsOf(value);

  if (fields === null) {
    problems.push(`${where}: not an object, expected ${EXPECTED_ENTRY}`);

    return null;
  }

  checkKeys(fields, LANGUAGE_KEYS, `${where}.`, problems);
  const folder = textOf(fields.get("folder"));
  const listingLocale = textOf(fields.get("listingLocale"));

  const region =
    folder === undefined ? undefined : FOLDER.exec(folder)?.groups?.region;

  if (folder === undefined || region === undefined) {
    problems.push(
      `${where}.folder: ${JSON.stringify(fields.get("folder"))} is not a <language>-<REGION> tag`
    );
  } else {
    const resolved = resolveAppLanguage([folder]);

    if (resolved !== appLanguage) {
      problems.push(
        `${where}.folder: "${folder}" is the App language ${resolved}, not ${appLanguage}`
      );
    }
  }

  if (listingLocale === undefined || !listingLocales.has(listingLocale)) {
    problems.push(
      `${where}.listingLocale: ${JSON.stringify(fields.get("listingLocale"))} is not a Listing locale of ${STORE_CONFIG}`
    );
  }

  if (
    folder === undefined ||
    region === undefined ||
    listingLocale === undefined
  ) {
    return null;
  }

  return {
    appLanguage,
    deviceLanguage: folder,
    folder,
    listingLocale,
    region,
  };
};

/**
 * Every App language's mapping, in Fitme's App language order. A supported
 * App language without one, or one Fitme doesn't support, is a problem.
 * @param {unknown} value The config's `languages`.
 * @param {Set<string>} listingLocales The Store listing's Listing locales.
 * @param {string} label Config label.
 * @param {string[]} problems Collects what's wrong.
 * @returns {Language[]} The mapped App languages.
 */
const readLanguages = (value, listingLocales, label, problems) => {
  const entries = fieldsOf(value);

  if (entries === null) {
    problems.push(`${label}: languages: not an object of App languages`);

    return [];
  }

  /** @type {Set<string>} */
  const supported = new Set(appLanguages);

  for (const key of entries.keys()) {
    if (!supported.has(key)) {
      problems.push(`${label}: languages.${key}: not an App language`);
    }
  }

  /** @type {Language[]} */
  const result = [];
  /** @type {Map<string, string[]>} */
  const folderUsers = new Map();
  /** @type {Map<string, string[]>} */
  const listingLocaleUsers = new Map();

  for (const appLanguage of appLanguages) {
    if (!entries.has(appLanguage)) {
      problems.push(
        `${label}: languages: no mapping for the App language ${appLanguage}; expected: "${appLanguage}": ${EXPECTED_ENTRY}`
      );
      continue;
    }

    const language = readLanguage(
      {
        appLanguage,
        listingLocales,
        value: entries.get(appLanguage),
        where: `${label}: languages.${appLanguage}`,
      },
      problems
    );

    if (language !== null) {
      addUser(folderUsers, language.folder, appLanguage);
      addUser(listingLocaleUsers, language.listingLocale, appLanguage);
      result.push(language);
    }
  }

  checkShared(folderUsers, "folder", label, problems);
  checkShared(listingLocaleUsers, "Listing locale", label, problems);

  return result;
};

/**
 * @param {string[]} problems Collects what's wrong.
 * @returns {Set<string>} The Store listing's Listing locales.
 */
const readListingLocales = (problems) => {
  const store = fieldsOf(readJson(STORE_CONFIG_FILE, STORE_CONFIG, problems));
  const info = fieldsOf(fieldsOf(store?.get("apple"))?.get("info"));

  return new Set(info?.keys());
};

/**
 * Reads the selection config and checks it against Fitme's App languages and
 * the Store listing's Listing locales.
 * @param {ConfigFile} config The selection config.
 * @returns {{problems: string[], selection: Selection}} Problems, if any.
 */
const loadSelection = (config) => {
  /** @type {string[]} */
  const problems = [];
  const listingLocales = readListingLocales(problems);
  const raw = readJson(config.file, config.label, problems);
  const fields = fieldsOf(raw);

  if (fields === null) {
    if (raw !== undefined) {
      problems.push(`${config.label}: not an object`);
    }

    return { problems, selection: { languages: [], scenes: [] } };
  }

  const selection = {
    languages: readLanguages(
      fields.get("languages"),
      listingLocales,
      config.label,
      problems
    ),
    scenes: readScenes(fields.get("scenes"), config.label, problems),
  };

  checkKeys(fields, CONFIG_KEYS, `${config.label}: `, problems);

  return { problems, selection };
};

/**
 * A filter's one value. parseArgs keeps every occurrence of the flag, so a
 * second one is refused rather than silently replacing the first.
 * @param {string} flag The flag.
 * @param {string[] | undefined} values Each occurrence's value.
 * @param {string[]} problems Collects what's wrong.
 * @returns {string | undefined} The value, when given once.
 */
const onlyValue = (flag, values, problems) => {
  if (values !== undefined && values.length > 1) {
    problems.push(
      `${flag}: given ${values.length} times; list the values once, comma-separated`
    );
  }

  return values?.length === 1 ? values[0] : undefined;
};

/**
 * A filter's values: null (all) when omitted or blank, otherwise every comma-
 * separated item, trimmed, which must be one of `known`.
 * @param {{flag: string, hint: (item: string) => string, known: string[], value: string | undefined}} options The filter.
 * @param {string[]} problems Collects what's wrong.
 * @returns {Set<string> | null} The values chosen.
 */
const parseFilter = ({ flag, hint, known, value }, problems) => {
  if (value === undefined || value.trim() === "") {
    return null;
  }

  const items = value.split(",").map((item) => item.trim());
  const chosen = new Set();

  if (items.includes("")) {
    problems.push(`${flag}: empty item in "${value}"`);
  }

  for (const item of items) {
    if (item === "") {
      continue;
    }

    if (chosen.has(item)) {
      problems.push(`${flag}: "${item}" listed twice`);
    } else if (known.includes(item)) {
      chosen.add(item);
    } else {
      problems.push(`${flag}: ${hint(item)}`);
    }
  }

  return chosen;
};

/**
 * What an unknown `--languages` item probably meant: a folder or Listing
 * locale instead of the App language, or a wrongly cased one.
 * @param {Language[]} languages The mapped App languages.
 * @param {string} item The unknown item.
 * @returns {string} The problem, with what was probably meant.
 */
const languageHint = (languages, item) => {
  const unknown = `unknown App language "${item}"`;
  const byFolder = languages.find((language) => language.folder === item);

  if (byFolder) {
    return `${unknown} (its folder; the App language is ${byFolder.appLanguage})`;
  }

  const byLocale = languages.find(
    (language) => language.listingLocale === item
  );

  if (byLocale) {
    return `${unknown} (its Listing locale; the App language is ${byLocale.appLanguage})`;
  }

  const byCase = languages.find(
    (language) => language.appLanguage.toLowerCase() === item.toLowerCase()
  );

  if (byCase) {
    return `${unknown} (the App language is ${byCase.appLanguage})`;
  }

  return `${unknown} (known: ${languages.map((language) => language.appLanguage).join(", ")})`;
};

/**
 * The run plan for a selection: every chosen Scene in every chosen App
 * language, App languages in Fitme's order and Scenes in the config's, so a
 * selective run names each capture exactly as a full run does.
 * @param {{languages?: string[], scenes?: string[], selection: Selection}} options The selection and the two filters.
 * @returns {{plan?: Plan, problems: string[]}} The plan, or the problems.
 */
export const planRun = ({ languages, scenes, selection }) => {
  /** @type {string[]} */
  const problems = [];
  const sceneIds = selection.scenes.map((scene) => scene.id);

  const chosenScenes = parseFilter(
    {
      flag: "--scenes",
      hint: (item) => `unknown Scene "${item}" (known: ${sceneIds.join(", ")})`,
      known: sceneIds,
      value: onlyValue("--scenes", scenes, problems),
    },
    problems
  );

  const chosenLanguages = parseFilter(
    {
      flag: "--languages",
      hint: (item) => languageHint(selection.languages, item),
      known: selection.languages.map((language) => language.appLanguage),
      value: onlyValue("--languages", languages, problems),
    },
    problems
  );

  if (problems.length > 0) {
    return { problems };
  }

  const planScenes = selection.scenes.filter(
    (scene) => chosenScenes?.has(scene.id) ?? true
  );

  const planLanguages = selection.languages.filter(
    (language) => chosenLanguages?.has(language.appLanguage) ?? true
  );

  return {
    plan: {
      captures: planLanguages.flatMap(({ appLanguage, folder }) =>
        planScenes.map((scene) => ({
          appLanguage,
          bare: `${BARE_DIR}/${folder}/${scene.id}.png`,
          folder,
          framed: `${FRAMED_DIR}/${folder}/${scene.id}.png`,
          scene: scene.id,
        }))
      ),
      complete:
        planScenes.length === selection.scenes.length &&
        planLanguages.length === selection.languages.length,
      languages: planLanguages,
      scenes: planScenes,
    },
    problems,
  };
};

/** @param {string[]} problems What's wrong. */
const report = (problems) => {
  for (const problem of problems) {
    console.error(problem);
  }
};

/**
 * Reads and decodes a planned PNG.
 * @param {string} file The PNG.
 * @param {FileResult} result Gets its hash and what's wrong.
 * @returns {DecodedPng | null} The image, when it decodes.
 */
const readImage = (file, result) => {
  let bytes;

  try {
    bytes = fs.readFileSync(file);
  } catch (error) {
    result.problems.push(
      error.code === "ENOENT"
        ? "missing"
        : `can't be read (${error.code ?? error.message})`
    );

    return null;
  }

  result.sha256 = sha256(bytes);

  try {
    return decodePng(bytes);
  } catch (error) {
    if (!(error instanceof PngError)) {
      throw error;
    }

    result.problems.push(`doesn't decode as a PNG: ${error.message}`);

    return null;
  }
};

/**
 * @param {DecodedPng} image The decoded PNG.
 * @returns {string[]} What's wrong with it, before comparing it to its pair.
 */
const framedProblems = (image) => {
  const size = sizeProblem(image, {
    height: FRAMED_HEIGHT,
    what: "Framed screenshot",
    width: FRAMED_WIDTH,
  });

  if (size !== null) {
    return [size];
  }

  return image.alpha
    ? []
    : ["no alpha channel; a Framed screenshot's exterior is transparent"];
};

/**
 * @param {Capture} capture A planned pair.
 * @returns {PairResult} Its result, before anything is read.
 */
const pairResult = ({ appLanguage, bare, folder, framed, scene }) => ({
  appLanguage,
  bare: { path: bare, problems: [], sha256: null },
  folder,
  framed: { path: framed, problems: [], sha256: null },
  ok: true,
  scene,
});

/**
 * @param {PairResult[]} results Every pair's result.
 * @param {string[]} problems Problems that aren't one pair's.
 * @returns {number} The exit code: 1 when anything is wrong.
 */
const reportPairs = (results, problems) => {
  for (const result of results) {
    result.ok =
      result.bare.problems.length === 0 && result.framed.problems.length === 0;

    for (const file of [result.bare, result.framed]) {
      report(file.problems.map((problem) => `${file.path}: ${problem}`));
    }
  }

  report(problems);
  const ok = problems.length === 0 && results.every((result) => result.ok);
  console.log(JSON.stringify({ captures: results, ok, problems }, null, 2));

  return ok ? 0 : 1;
};

/**
 * Builds every planned Framed screenshot from its Bare screenshot. A Bare
 * screenshot that isn't a 1206×2622 opaque portrait PNG is refused, and its
 * Framed screenshot isn't written.
 * @param {Plan} plan The run plan.
 * @param {string} root Where marketing/screenshots/ is.
 * @returns {number} The exit code.
 */
const frameRun = (plan, root) => {
  const results = plan.captures.map((capture) => {
    const result = pairResult(capture);
    const bare = readImage(path.join(root, capture.bare), result.bare);

    if (bare !== null) {
      result.bare.problems.push(...bareProblems(bare));
    }

    if (bare === null || result.bare.problems.length > 0) {
      result.framed.problems.push("not framed: its Bare screenshot is refused");

      return result;
    }

    const bytes = encodePng(frameScreenshot(bare));
    writeAtomically(path.join(root, capture.framed), bytes);
    result.framed.sha256 = sha256(bytes);

    return result;
  });

  return reportPairs(results, []);
};

/**
 * @param {string} dir A directory.
 * @returns {fs.Dirent[]} What's in it, by name, or nothing when it's missing.
 */
const listDir = (dir) => {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => !IGNORED.has(entry.name))
      .toSorted((a, b) => (a.name < b.name ? -1 : Number(a.name > b.name)));
  } catch (error) {
    if (error.code === "ENOENT") {
      return [];
    }

    throw error;
  }
};

/**
 * Everything under the Bare and Framed folders that's no Scene in no App
 * language's folder: the folders hold the collection and nothing else. The
 * collection's other pairs, those a selection leaves out, aren't checked.
 * @param {Selection} selection The Scenes and App languages.
 * @param {string} root Where marketing/screenshots/ is.
 * @returns {string[]} One problem per unexpected file or folder.
 */
export const extraProblems = ({ languages, scenes }, root) => {
  const folders = new Set(languages.map(({ folder }) => folder));
  const names = new Set(scenes.map(({ id }) => `${id}.png`));

  return [BARE_DIR, FRAMED_DIR].flatMap((dir) =>
    listDir(path.join(root, dir)).flatMap((entry) => {
      const folder = `${dir}/${entry.name}`;

      if (!(entry.isDirectory() && folders.has(entry.name))) {
        return [
          `${folder}: unexpected ${entry.isDirectory() ? "folder" : "file"}, not an App language's folder`,
        ];
      }

      return listDir(path.join(root, folder))
        .filter((file) => !(file.isFile() && names.has(file.name)))
        .map(
          (file) => `${folder}/${file.name}: unexpected, not one of the Scenes`
        );
    })
  );
};

/**
 * Adds a problem to every Bare screenshot whose pixels another planned one
 * has too: each pair is its own Scene in its own App language.
 * @param {{hash: string, result: PairResult}[]} bares Each decoded Bare screenshot's pixel hash.
 */
const checkDuplicates = (bares) => {
  for (const { hash, result } of bares) {
    const others = bares
      .filter((other) => other.hash === hash && other.result !== result)
      .map((other) => other.result.bare.path);

    if (others.length > 0) {
      result.bare.problems.push(`same pixels as ${others.join(", ")}`);
    }
  }
};

/**
 * Checks one planned pair, reading both screenshots.
 * @param {{capture: Capture, result: PairResult, root: string}} pair The pair.
 * @returns {{bareHash: string | null, bareScreen: string | null, framedScreen: string | null}} Its hashes, for the checks across pairs.
 */
const checkPair = ({ capture, result, root }) => {
  const bare = readImage(path.join(root, capture.bare), result.bare);
  const framed = readImage(path.join(root, capture.framed), result.framed);
  const hashes = { bareHash: null, bareScreen: null, framedScreen: null };

  if (bare !== null) {
    result.bare.problems.push(...bareProblems(bare));
  }

  if (framed !== null) {
    result.framed.problems.push(...framedProblems(framed));
  }

  const bareOk = bare !== null && result.bare.problems.length === 0;

  if (bareOk) {
    hashes.bareHash = sha256(bare.pixels);
    hashes.bareScreen = screenHash(bare);
  }

  if (!bareOk || framed === null || result.framed.problems.length > 0) {
    return hashes;
  }

  const mismatch = comparePair({ bare, framed });
  result.framed.problems.push(...mismatch);

  if (mismatch.length > 0) {
    hashes.framedScreen = screenHash(framed);
  }

  return hashes;
};

/**
 * Checks the requested set: every planned pair there, each Framed screenshot
 * matching its Bare one, no two pairs the same image, and nothing in the
 * folders outside the collection.
 * @param {{plan: Plan, root: string, selection: Selection}} run The plan, where it is and the whole collection.
 * @returns {{problems: string[], results: PairResult[]}} Each pair's result, and the problems that are no pair's.
 */
export const checkPairs = ({ plan, root, selection }) => {
  const checked = plan.captures.map((capture) => {
    const result = pairResult(capture);

    return { result, ...checkPair({ capture, result, root }) };
  });

  checkDuplicates(
    checked.flatMap(({ bareHash, result }) =>
      bareHash === null ? [] : [{ hash: bareHash, result }]
    )
  );

  for (const { framedScreen, result } of checked) {
    const source = checked.find(
      (other) =>
        other.result !== result &&
        framedScreen !== null &&
        other.bareScreen === framedScreen
    );

    if (source) {
      result.framed.problems.push(
        `its screen is ${source.result.bare.path}, another pair's Bare screenshot`
      );
    }
  }

  const results = checked.map(({ result }) => result);

  for (const result of results) {
    result.ok =
      result.bare.problems.length === 0 && result.framed.problems.length === 0;
  }

  return { problems: extraProblems(selection, root), results };
};

/**
 * The check command: checks the requested set and reports every pair.
 * @param {{plan: Plan, root: string, selection: Selection}} run The plan, where it is and the whole collection.
 * @returns {number} The exit code.
 */
const checkRun = (run) => {
  const { problems, results } = checkPairs(run);

  return reportPairs(results, problems);
};

/**
 * Runs the plan through the one-attempt command, once the provenance reads
 * and the output directory is new or empty.
 * @param {{attemptCommand: string[], plan: Plan, values: {"attempt-timeout"?: string, out?: string, provenance?: string}}} options The run.
 * @returns {Promise<number> | number} The exit code.
 */
const captureRun = ({ attemptCommand, plan, values }) => {
  const { problems, provenance } = readProvenance({
    env: process.env,
    file: values.provenance ?? "",
  });

  if (provenance === undefined) {
    report(problems);

    return 1;
  }

  const out = values.out ?? "";
  const outProblem = prepareOut(out);

  if (outProblem !== null) {
    report([outProblem]);

    return 1;
  }

  const seconds = Number(
    values["attempt-timeout"] ?? DEFAULT_ATTEMPT_TIMEOUT_SECONDS
  );

  return runCaptures({
    command: attemptCommand,
    env: process.env,
    out,
    plan,
    provenance,
    timeoutMs: seconds * 1000,
  });
};

/** @param {string[]} args Command arguments, up to a `--`. */
const parseCommand = (args) => {
  try {
    return parseArgs({
      allowPositionals: true,
      args,
      options: {
        "attempt-timeout": { type: "string" },
        config: { type: "string" },
        from: { type: "string" },
        languages: { multiple: true, type: "string" },
        out: { type: "string" },
        provenance: { type: "string" },
        report: { type: "string" },
        root: { type: "string" },
        scenes: { multiple: true, type: "string" },
      },
    });
  } catch {
    return null;
  }
};

/**
 * Whether the options fit the command: `stage` takes --from and --report
 * and no filter; `run` alone takes the attempt command
 * after `--` and its own options, and needs --out and --provenance.
 * @param {string} command The command.
 * @param {{attemptCommand: string[] | null, values: Record<string, unknown>}} parsed Its options.
 * @returns {boolean} Whether they fit.
 */
const fitsCommand = (command, { attemptCommand, values }) => {
  const given = (/** @type {string} */ name) => values[name] !== undefined;

  if (Object.values(values).includes("")) {
    return false;
  }

  if (command === "run") {
    return (
      attemptCommand !== null &&
      attemptCommand.length > 0 &&
      given("out") &&
      given("provenance") &&
      !given("root") &&
      (!given("attempt-timeout") ||
        SECONDS.test(String(values["attempt-timeout"])))
    );
  }

  if (attemptCommand !== null) {
    return false;
  }

  if (command === "combine") {
    return (
      given("from") &&
      given("out") &&
      ["attempt-timeout", "report", "provenance", "root"].every(
        (name) => !given(name)
      )
    );
  }

  if (command === "stage") {
    return (
      given("from") &&
      given("report") &&
      ["attempt-timeout", "languages", "out", "provenance", "scenes"].every(
        (name) => !given(name)
      )
    );
  }

  return (
    ["from", "report", "out", "provenance", "attempt-timeout"].every(
      (name) => !given(name)
    ) && !(command === "plan" && given("root"))
  );
};

/**
 * Stages a run's output in the checkout.
 * @param {{from?: string, report?: string, root?: string}} values The command's options.
 * @param {Selection} selection The collection.
 * @returns {number} The exit code.
 */
const stageCommand = ({ from, report: reportDir, root }, selection) =>
  stageRun({
    env: process.env,
    from: from ?? "",
    report: reportDir ?? "",
    root: root ?? DEFAULT_ROOT,
    selection,
    tools: { checkPairs, extraProblems, planRun },
  });

/**
 * @param {string[]} args Command arguments.
 * @returns {Promise<number> | number} The exit code.
 */
const main = (args) => {
  const end = args.indexOf("--");
  const parsed = parseCommand(end === -1 ? args : args.slice(0, end));
  const attemptCommand = end === -1 ? null : args.slice(end + 1);
  const command = parsed?.positionals[0] ?? "";

  if (
    parsed === null ||
    parsed.positionals.length !== 1 ||
    !COMMANDS.has(command) ||
    !fitsCommand(command, { attemptCommand, values: parsed.values })
  ) {
    console.error(USAGE);

    return 2;
  }

  const { config: configArg, languages, root, scenes } = parsed.values;

  const config =
    configArg === undefined
      ? { file: DEFAULT_CONFIG_FILE, label: DEFAULT_CONFIG }
      : { file: configArg, label: configArg };

  const loaded = loadSelection(config);

  if (loaded.problems.length > 0) {
    report(loaded.problems);

    return 1;
  }

  if (command === "stage") {
    return stageCommand(parsed.values, loaded.selection);
  }

  const { plan, problems } = planRun({
    languages,
    scenes,
    selection: loaded.selection,
  });

  if (plan === undefined) {
    report(problems);

    return 1;
  }

  if (command === "combine") {
    return combineRuns({
      from: parsed.values.from,
      out: parsed.values.out,
      plan,
    });
  }

  if (command === "frame") {
    return frameRun(plan, root ?? DEFAULT_ROOT);
  }

  if (command === "check") {
    return checkRun({
      plan,
      root: root ?? DEFAULT_ROOT,
      selection: loaded.selection,
    });
  }

  if (command === "run") {
    return captureRun({
      attemptCommand: attemptCommand ?? [],
      plan,
      values: parsed.values,
    });
  }

  console.log(JSON.stringify(plan, null, 2));

  return 0;
};

if (process.argv[1] === import.meta.filename) {
  process.exitCode = await main(process.argv.slice(2));
}
