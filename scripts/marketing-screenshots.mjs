/// <reference types="node" />

// The marketing screenshots' run plan: which Scenes in which App languages a
// capture run makes, and where each Bare screenshot and Framed screenshot
// goes. The Scenes and each App language's folder and Listing locale live in
// marketing/screenshots/selection.json; the App languages themselves are
// Fitme's own list (@fitme/core), so a new one without a mapping fails here.
// A dry run: no simulator, secret or network, and nothing is written.
//
// Usage: node scripts/marketing-screenshots.mjs plan [--scenes a,b]
//        [--languages x,y] [--config file]
//        Prints the plan as JSON. An omitted or blank filter means all of its
//        values; both select their cross product, in the full plan's order.
//
// It imports @fitme/core's source by path, not by package name: the scripts'
// CI job runs with no install (Node strips the types itself).
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  appLanguages,
  resolveAppLanguage,
} from "../packages/core/src/models.ts";

/**
 * @typedef {{description: string, exerciseSlug?: string, id: string}} Scene
 * @typedef {{appLanguage: string, deviceLanguage: string, folder: string, listingLocale: string, region: string}} Language
 * @typedef {{languages: Language[], scenes: Scene[]}} Selection
 * @typedef {{appLanguage: string, bare: string, folder: string, framed: string, scene: string}} Capture
 * @typedef {{captures: Capture[], complete: boolean, languages: Language[], scenes: Scene[]}} Plan
 * @typedef {{file: string, label: string}} ConfigFile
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

const USAGE =
  "Usage: node scripts/marketing-screenshots.mjs plan [--scenes a,b] [--languages x,y] [--config file]";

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

// JSON values are read through these three, so the rest of the file works
// with text, fields and lists rather than whatever the file held.
/**
 * @param {unknown} value Parsed JSON value.
 * @returns {string | undefined} The text, when it's text.
 */
const textOf = (value) => (String(value) === value ? String(value) : undefined);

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
const planRun = ({ languages, scenes, selection }) => {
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

/** @param {string[]} args Command arguments. */
const parseCommand = (args) => {
  try {
    return parseArgs({
      allowPositionals: true,
      args,
      options: {
        config: { type: "string" },
        languages: { multiple: true, type: "string" },
        scenes: { multiple: true, type: "string" },
      },
    });
  } catch {
    return null;
  }
};

/** @param {string[]} args Command arguments. */
const main = (args) => {
  const parsed = parseCommand(args);

  if (
    parsed === null ||
    parsed.positionals.length !== 1 ||
    parsed.positionals[0] !== "plan" ||
    parsed.values.config === ""
  ) {
    console.error(USAGE);

    return 2;
  }

  const { config: configArg, languages, scenes } = parsed.values;

  const config =
    configArg === undefined
      ? { file: DEFAULT_CONFIG_FILE, label: DEFAULT_CONFIG }
      : { file: configArg, label: configArg };

  const loaded = loadSelection(config);

  if (loaded.problems.length > 0) {
    report(loaded.problems);

    return 1;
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

  console.log(JSON.stringify(plan, null, 2));

  return 0;
};

if (process.argv[1] === import.meta.filename) {
  process.exitCode = main(process.argv.slice(2));
}
