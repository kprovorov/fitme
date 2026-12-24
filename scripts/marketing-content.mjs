/// <reference types="node" />

// The marketing screenshots' content: one fictional athlete, their four-day
// Plan and training history (marketing/screenshots/content/training.json,
// shared by every App language, weights in kg) and each App language's
// translated text (marketing/screenshots/content/languages/<App language>.json:
// the Plan and Routine names and both Arnold Conversations). This module reads
// and checks them, and builds each Scene's snapshot: the data a capture
// serves, shaped as the Public API answers it, in the units of the capture's
// region. Nothing here knows about Maestro or navigation.
//
// Usage: node scripts/marketing-content.mjs check [--content dir] [--config file]
//        Checks the content against every capture of the full run plan.
//        node scripts/marketing-content.mjs show --scene id --language code
//        [--content dir] [--config file]
//        Prints one Scene's snapshot in one App language as JSON, without the
//        athlete's email, which only loadSceneContent's caller supplies.
//
// It imports @fitme/core's source by path, not by package name: the scripts'
// CI job runs with no install (Node strips the types itself).
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  MAX_AGE,
  MAX_BODY_HEIGHT,
  MAX_BODY_WEIGHT,
  MAX_EXERCISE_SLUG_LENGTH,
  MAX_EXERCISES_PER_ROUTINE,
  MAX_FREQUENCY,
  MAX_PLAN_NAME_LENGTH,
  MAX_PLAN_TEXT_LENGTH,
  MAX_REPS,
  MAX_REST_SECONDS,
  MAX_ROUTINES_PER_PLAN,
  MAX_SETS_PER_EXERCISE,
  MAX_WEIGHT,
  MAX_WORKOUT_DURATION_MINUTES,
  MIN_AGE,
  MIN_FREQUENCY,
} from "../packages/core/src/limits.ts";
import {
  appLanguages,
  experienceLevels,
  genders,
  goals,
  measurementSystems,
  places,
} from "../packages/core/src/models.ts";

/**
 * @typedef {{appLanguage: string, folder: string, scene: string}} Capture
 * @typedef {{description: string, exerciseSlug?: string, id: string}} PlanScene
 * @typedef {{kg: number, lbs: number}} Load
 * @typedef {{load: string, reps: number, restSeconds: number, sets: number, slug: string, weightKg: number}} PlannedExercise
 * @typedef {{exercises: PlannedExercise[], key: string}} PlannedRoutine
 * @typedef {{reps: number, weightKg: number}} Result
 * @typedef {{age: number, firstName: string, gender: string, heightCm: number, lastName: string, weightKg: number}} Athlete
 * @typedef {{default: string, loads: Map<string, Load>, regions: Map<string, string>}} Units
 * @typedef {{experienceLevel: string, frequency: number, goal: string, place: string, routines: PlannedRoutine[], workoutDuration: number}} TrainingPlan
 * @typedef {{durationMinutes: number, minutesBeforeCapture: number, results: Map<string, Result[]>, routine: string}} FinishedSession
 * @typedef {{exerciseSlug: string, expectedLoggedSets: number, restRemainingSeconds: number, routine: string, startedMinutesBeforeCapture: number, startingLoggedSets: number}} BenchPress
 * @typedef {{capturedAt: string, history: FinishedSession[], weeklyStreak: number}} WorkoutTab
 * @typedef {{athlete: Athlete, benchPress: BenchPress, capturedAt: string, history: FinishedSession[], plan: TrainingPlan, units: Units, warmupSlugs: string[], workoutTab: WorkoutTab}} Training
 * @typedef {{message: string, reply: string}} ConversationText
 * @typedef {{planName: string, planProposal: ConversationText, routineNames: Map<string, string>, warmup: ConversationText}} LanguageText
 * @typedef {{languages: Map<string, LanguageText>, training: Training}} Content
 * @typedef {{id: string, order: number, reps_recommended: number, rest_recommended: number, weight_recommended: number}} PlanSet
 * @typedef {{exercise_slug: string, id: string, order: number, sets: PlanSet[]}} PlanExercise
 * @typedef {{description: string, exercises: PlanExercise[], id: string, name: string, order: number}} PlanRoutine
 * @typedef {{created_at: string, description: null, experience_level: string, frequency: number, goal: string, id: string, is_active: boolean, name: string, note: null, place: string, routines: PlanRoutine[], updated_at: string, weight_unit: string, workout_duration: number}} SavedPlan
 * @typedef {{id: string, logged_at: string | null, note: null, order: number, reps_completed: number | null, reps_recommended: number, rest_recommended: number, weight_completed: number | null, weight_recommended: number}} SessionSet
 * @typedef {{number: number, reps_completed: number, weight_completed: number | null}} PreviousSet
 * @typedef {{exercise_slug: string, id: string, order: number, previous_sets: PreviousSet[], sets: SessionSet[]}} SessionExercise
 * @typedef {{exercises: SessionExercise[], finished_at: string | null, id: string, personal_records: never[], plan: {id: string, name: string}, routine: {id: string, name: string}, started_at: string, status: string, weight_unit: string}} WorkoutSession
 * @typedef {{height: string, measurement_system: string, weight: string}} SnapshotUnits
 * @typedef {{number: number, reps: number, weight: number}} LoggedSet
 * @typedef {{
 *   exerciseSlug: string,
 *   expected: {currentSet: number, inactiveSets: number[], loggedSets: LoggedSet[], rest: {durationSeconds: number, remainingSeconds: number}},
 *   id: string,
 *   logs: LoggedSet[],
 *   routineId: string,
 *   starting: {loggedSets: LoggedSet[]},
 *   workoutSessionId: string
 * }} WorkoutSessionExerciseState
 * @typedef {{input: Record<string, unknown>, output?: Record<string, unknown>, toolCallId: string, toolName: string}} ToolCall
 * @typedef {{reply: string, toolCalls: ToolCall[], userMessage: string}} Conversation
 * @typedef {{
 *   appLanguage: string,
 *   athlete: {email?: string, first_name: string, last_name: string},
 *   capturedAt: string,
 *   conversation?: Conversation,
 *   exerciseNotes: never[],
 *   folder: string,
 *   plan: SavedPlan,
 *   profile: {age: number, gender: string, height: number, measurement_system: string, units: {height: string, weight: string}, weight: number},
 *   region: string,
 *   scene: string,
 *   units: SnapshotUnits,
 *   weeklyStreak?: number,
 *   workoutSessionExercise?: WorkoutSessionExerciseState,
 *   workoutSessions: WorkoutSession[]
 * }} Snapshot
 */

const DEFAULT_CONTENT_DIR = fileURLToPath(
  new URL("../marketing/screenshots/content", import.meta.url)
);

const PLAN_SCRIPT = fileURLToPath(
  new URL("marketing-screenshots.mjs", import.meta.url)
);

const USAGE = [
  "Usage: node scripts/marketing-content.mjs check [--content dir] [--config file]",
  "       node scripts/marketing-content.mjs show --scene id --language code [--content dir] [--config file]",
  "       node scripts/marketing-content.mjs requests [--content dir] [--config file]",
].join("\n");

/** The Scenes with content of their own; every other Scene shows the base. */
export const BENCH_PRESS_SCENE = "bench-press";
export const PLAN_PROPOSAL_SCENE = "arnold-plan-proposal";
export const WARMUP_SCENE = "arnold-warmup";

/** The Workout tab, captured on a day of its own, later the same week. */
export const WORKOUT_TAB_SCENE = "workout-tab";

/** The Plan's own screen, which shows every Routine's Exercises. */
export const PLAN_DETAIL_SCENE = "plan-detail";

// The language every other one is compared with, so text left in English is
// caught.
const SOURCE_LANGUAGE = "en";

const KG_TO_LBS = 2.20462;
const CM_TO_IN = 0.393701;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_DAY = 24 * 60;
const DAYS_PER_WEEK = 7;

// When the Plan was made, before the capture.
const PLAN_AGE_DAYS = 28;

// The time between two sets logged in the open session.
const MINUTES_PER_OPEN_SET = 3;

// A load's increment, in either unit, is at most this.
const MAX_INCREMENT = 100;

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const CAMEL = /^[a-z][a-zA-Z0-9]*$/u;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;
const REGION_CODE = /^[A-Z]{2}$/u;
const FOLDER_REGION = /-(?<region>[A-Z]{2})$/u;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const JSON_FILE = /\.json$/u;

/** Content that can't make a snapshot: every problem, one per line. */
export class ContentError extends Error {
  /** @param {string[]} problems What's wrong. */
  constructor(problems) {
    super(problems.join("\n"));
    this.name = "ContentError";
    /** @type {string[]} */
    this.problems = problems;
  }
}

// ---------------------------------------------------------------------------
// Reading JSON values: the rest of the file works with text, numbers, fields
// and lists rather than whatever the file held.

/**
 * @param {unknown} value Parsed JSON value.
 * @returns {string | undefined} The text, when it's text.
 */
const textOf = (value) => (String(value) === value ? String(value) : undefined);

/**
 * @param {unknown} value Parsed JSON value.
 * @returns {number | undefined} The number, when it's a finite one.
 */
const numberOf = (value) =>
  Number(value) === value && Number.isFinite(value) ? Number(value) : undefined;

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
 * An object's fields, which must be exactly `keys`: an unknown key and a
 * missing one are both problems.
 * @param {unknown} value Parsed JSON value.
 * @param {string[] | null} keys The keys it must have, or null for any.
 * @param {string} where Problem prefix.
 * @param {string[]} problems Collects what's wrong.
 * @returns {Map<string, unknown> | null} Its fields, when it's an object.
 */
const fieldsOf = (value, keys, where, problems) => {
  if (!(value instanceof Object) || Array.isArray(value)) {
    problems.push(`${where}: not an object`);

    return null;
  }

  const fields = new Map(Object.entries(value));

  if (keys !== null) {
    for (const key of fields.keys()) {
      if (!keys.includes(key)) {
        problems.push(`${where}.${key}: unknown key`);
      }
    }

    for (const key of keys) {
      if (!fields.has(key)) {
        problems.push(`${where}.${key}: missing`);
      }
    }
  }

  return fields;
};

/**
 * Non-blank text without surrounding whitespace, at most `maxLength` long.
 * @param {unknown} value Parsed JSON value.
 * @param {number} maxLength Longest it may be.
 * @param {string} where Problem prefix.
 * @param {string[]} problems Collects what's wrong.
 * @returns {string} The text, or "" with a problem.
 */
const readText = (value, maxLength, where, problems) => {
  const text = textOf(value);

  if (text === undefined || text.trim() === "") {
    problems.push(`${where}: not text`);

    return "";
  }

  if (text.trim() !== text) {
    problems.push(`${where}: starts or ends with whitespace`);
  } else if (text.length > maxLength) {
    problems.push(`${where}: longer than ${maxLength} characters`);
  }

  return text;
};

/**
 * @param {unknown} value Parsed JSON value.
 * @param {{integer?: boolean, max: number, min: number}} bounds Its bounds.
 * @param {string} where Problem prefix.
 * @param {string[]} problems Collects what's wrong.
 * @returns {number} The number, or its minimum with a problem.
 */
const readNumber = (value, { integer = true, max, min }, where, problems) => {
  const number = numberOf(value);

  if (
    number === undefined ||
    (integer && !Number.isInteger(number)) ||
    number < min ||
    number > max
  ) {
    const kind = integer ? "a whole number" : "a number";
    problems.push(
      `${where}: ${JSON.stringify(value)} is not ${kind} from ${min} to ${max}`
    );

    return min;
  }

  return number;
};

/**
 * @param {unknown} value Parsed JSON value.
 * @param {readonly string[]} values What it may be.
 * @param {string} where Problem prefix.
 * @param {string[]} problems Collects what's wrong.
 * @returns {string} The value, or "" with a problem.
 */
const readOneOf = (value, values, where, problems) => {
  const text = textOf(value);

  if (text === undefined || !values.includes(text)) {
    problems.push(
      `${where}: ${JSON.stringify(value)} is not one of ${values.join(", ")}`
    );

    return "";
  }

  return text;
};

/**
 * @param {unknown} value Parsed JSON value.
 * @param {string} where Problem prefix.
 * @param {string[]} problems Collects what's wrong.
 * @returns {string} The Exercise slug, or "" with a problem.
 */
const readSlug = (value, where, problems) => {
  const slug = textOf(value);

  if (
    slug === undefined ||
    !KEBAB.test(slug) ||
    slug.length > MAX_EXERCISE_SLUG_LENGTH
  ) {
    problems.push(`${where}: ${JSON.stringify(value)} is not an Exercise slug`);

    return "";
  }

  return slug;
};

/**
 * Whether a weight sits on its load's increment (0, bodyweight, always does).
 * @param {number} value The weight.
 * @param {number} step The increment.
 * @returns {boolean} Whether it's a whole number of steps.
 */
const onStep = (value, step) =>
  Math.abs(value / step - Math.round(value / step)) < 1e-9;

/**
 * A weight in kg on its load's metric increment.
 * @param {unknown} value Parsed JSON value.
 * @param {Load | undefined} load The Exercise's load.
 * @param {string} where Problem prefix.
 * @param {string[]} problems Collects what's wrong.
 * @returns {number} The weight in kg.
 */
const readKg = (value, load, where, problems) => {
  const kg = readNumber(
    value,
    { integer: false, max: MAX_WEIGHT, min: 0 },
    where,
    problems
  );

  if (load && !onStep(kg, load.kg)) {
    problems.push(`${where}: ${kg} kg is not a multiple of ${load.kg} kg`);
  }

  return kg;
};

// ---------------------------------------------------------------------------
// Units.

/**
 * A rounded value: the nearest multiple of `step`, to 2 decimals.
 * @param {number} value The value.
 * @param {number} step The increment.
 * @returns {number} The rounded value.
 */
const roundTo = (value, step) =>
  Number((Math.round(value / step) * step).toFixed(2));

/**
 * A weight in kilograms in pounds, on the US gym increment of its load.
 * @param {number} kg The weight in kg.
 * @param {Load} load The Exercise's load.
 * @returns {number} The weight in lbs.
 */
export const toLbs = (kg, load) => roundTo(kg * KG_TO_LBS, load.lbs);

// ---------------------------------------------------------------------------
// The training file.

/**
 * @param {unknown} value The training file's `athlete`.
 * @param {string[]} problems Collects what's wrong.
 * @returns {Athlete} The athlete.
 */
const readAthlete = (value, problems) => {
  const where = "training.athlete";

  const fields = fieldsOf(
    value,
    ["age", "firstName", "gender", "heightCm", "lastName", "weightKg"],
    where,
    problems
  );

  return {
    age: readNumber(
      fields?.get("age"),
      { max: MAX_AGE, min: MIN_AGE },
      `${where}.age`,
      problems
    ),
    firstName: readText(
      fields?.get("firstName"),
      MAX_PLAN_NAME_LENGTH,
      `${where}.firstName`,
      problems
    ),
    gender: readOneOf(
      fields?.get("gender"),
      genders,
      `${where}.gender`,
      problems
    ),
    heightCm: readNumber(
      fields?.get("heightCm"),
      { max: MAX_BODY_HEIGHT, min: 1 },
      `${where}.heightCm`,
      problems
    ),
    lastName: readText(
      fields?.get("lastName"),
      MAX_PLAN_NAME_LENGTH,
      `${where}.lastName`,
      problems
    ),
    weightKg: readNumber(
      fields?.get("weightKg"),
      { max: MAX_BODY_WEIGHT, min: 1 },
      `${where}.weightKg`,
      problems
    ),
  };
};

/**
 * @param {unknown} value The training file's `units`.
 * @param {string[]} problems Collects what's wrong.
 * @returns {Units} The units.
 */
const readUnits = (value, problems) => {
  const where = "training.units";

  const fields = fieldsOf(
    value,
    ["default", "loads", "regions"],
    where,
    problems
  );

  /** @type {Map<string, string>} */
  const regions = new Map();
  /** @type {Map<string, Load>} */
  const loads = new Map();

  const regionFields =
    fields &&
    fieldsOf(fields.get("regions"), null, `${where}.regions`, problems);

  for (const [region, system] of regionFields ?? []) {
    if (!REGION_CODE.test(region)) {
      problems.push(`${where}.regions.${region}: not a region`);
    }

    regions.set(
      region,
      readOneOf(
        system,
        measurementSystems,
        `${where}.regions.${region}`,
        problems
      )
    );
  }

  const loadFields =
    fields && fieldsOf(fields.get("loads"), null, `${where}.loads`, problems);

  for (const [name, entry] of loadFields ?? []) {
    const at = `${where}.loads.${name}`;
    const load = fieldsOf(entry, ["kg", "lbs"], at, problems);
    const increment = { integer: false, max: MAX_INCREMENT, min: 0.25 };

    loads.set(name, {
      kg: readNumber(load?.get("kg"), increment, `${at}.kg`, problems),
      lbs: readNumber(load?.get("lbs"), increment, `${at}.lbs`, problems),
    });
  }

  return {
    default: readOneOf(
      fields?.get("default"),
      measurementSystems,
      `${where}.default`,
      problems
    ),
    loads,
    regions,
  };
};

/**
 * @param {unknown} value One Routine's Exercise.
 * @param {{loads: Map<string, Load>, slugs: Set<string>, where: string}} context What it's checked against.
 * @param {string[]} problems Collects what's wrong.
 * @returns {PlannedExercise} The Exercise.
 */
const readExercise = (value, { loads, slugs, where }, problems) => {
  const fields = fieldsOf(
    value,
    ["load", "reps", "restSeconds", "sets", "slug", "weightKg"],
    where,
    problems
  );

  const slug = readSlug(fields?.get("slug"), `${where}.slug`, problems);

  if (slugs.has(slug)) {
    problems.push(`${where}.slug: "${slug}" is already in the Plan`);
  }

  slugs.add(slug);

  const load = readOneOf(
    fields?.get("load"),
    [...loads.keys()],
    `${where}.load`,
    problems
  );

  return {
    load,
    reps: readNumber(
      fields?.get("reps"),
      { max: MAX_REPS, min: 1 },
      `${where}.reps`,
      problems
    ),
    restSeconds: readNumber(
      fields?.get("restSeconds"),
      { max: MAX_REST_SECONDS, min: 0 },
      `${where}.restSeconds`,
      problems
    ),
    sets: readNumber(
      fields?.get("sets"),
      { max: MAX_SETS_PER_EXERCISE, min: 1 },
      `${where}.sets`,
      problems
    ),
    slug,
    weightKg: readKg(
      fields?.get("weightKg"),
      loads.get(load),
      `${where}.weightKg`,
      problems
    ),
  };
};

/**
 * @param {unknown} value One Routine of the Plan.
 * @param {{keys: Set<string>, loads: Map<string, Load>, slugs: Set<string>, where: string}} context What it's checked against.
 * @param {string[]} problems Collects what's wrong.
 * @returns {PlannedRoutine} The Routine.
 */
const readRoutine = (value, { keys, loads, slugs, where }, problems) => {
  const fields = fieldsOf(value, ["exercises", "key"], where, problems);
  const key = textOf(fields?.get("key")) ?? "";

  if (!CAMEL.test(key)) {
    problems.push(
      `${where}.key: ${JSON.stringify(fields?.get("key"))} is not a camelCase key`
    );
  } else if (keys.has(key)) {
    problems.push(`${where}.key: "${key}" listed twice`);
  }

  keys.add(key);
  const items = itemsOf(fields?.get("exercises"));

  if (
    items === null ||
    items.length === 0 ||
    items.length > MAX_EXERCISES_PER_ROUTINE
  ) {
    problems.push(
      `${where}.exercises: not a list of 1 to ${MAX_EXERCISES_PER_ROUTINE} Exercises`
    );

    return { exercises: [], key };
  }

  return {
    exercises: items.map((item, index) =>
      readExercise(
        item,
        { loads, slugs, where: `${where}.exercises[${index}]` },
        problems
      )
    ),
    key,
  };
};

/**
 * @param {unknown} value The training file's `plan`.
 * @param {Map<string, Load>} loads The loads.
 * @param {string[]} problems Collects what's wrong.
 * @returns {TrainingPlan} The Plan.
 */
const readPlan = (value, loads, problems) => {
  const where = "training.plan";

  const fields = fieldsOf(
    value,
    [
      "experienceLevel",
      "frequency",
      "goal",
      "place",
      "routines",
      "workoutDuration",
    ],
    where,
    problems
  );

  const items = itemsOf(fields?.get("routines"));
  /** @type {PlannedRoutine[]} */
  let routines = [];

  if (
    items === null ||
    items.length === 0 ||
    items.length > MAX_ROUTINES_PER_PLAN
  ) {
    problems.push(
      `${where}.routines: not a list of 1 to ${MAX_ROUTINES_PER_PLAN} Routines`
    );
  } else {
    const context = { keys: new Set(), loads, slugs: new Set() };
    routines = items.map((item, index) =>
      readRoutine(
        item,
        { ...context, where: `${where}.routines[${index}]` },
        problems
      )
    );
  }

  return {
    experienceLevel: readOneOf(
      fields?.get("experienceLevel"),
      experienceLevels,
      `${where}.experienceLevel`,
      problems
    ),
    frequency: readNumber(
      fields?.get("frequency"),
      { max: MAX_FREQUENCY, min: MIN_FREQUENCY },
      `${where}.frequency`,
      problems
    ),
    goal: readOneOf(fields?.get("goal"), goals, `${where}.goal`, problems),
    place: readOneOf(fields?.get("place"), places, `${where}.place`, problems),
    routines,
    workoutDuration: readNumber(
      fields?.get("workoutDuration"),
      { max: MAX_WORKOUT_DURATION_MINUTES, min: 1 },
      `${where}.workoutDuration`,
      problems
    ),
  };
};

/**
 * One finished session of the history: a Routine of the Plan, before the
 * capture. An Exercise it lists results for logged those; every other one of
 * its Routine logged its targets.
 * @param {unknown} value One entry of the training file's `history`.
 * @param {{loads: Map<string, Load>, plan: TrainingPlan, where: string}} context What it's checked against.
 * @param {string[]} problems Collects what's wrong.
 * @returns {FinishedSession} The session.
 */
const readSession = (value, { loads, plan, where }, problems) => {
  const fields = fieldsOf(
    value,
    ["durationMinutes", "minutesBeforeCapture", "results", "routine"],
    where,
    problems
  );

  const routineKey = textOf(fields?.get("routine")) ?? "";
  const routine = plan.routines.find(({ key }) => key === routineKey);

  if (routine === undefined) {
    problems.push(
      `${where}.routine: ${JSON.stringify(fields?.get("routine"))} is not a Routine of the Plan`
    );
  }

  const durationMinutes = readNumber(
    fields?.get("durationMinutes"),
    { max: 600, min: 1 },
    `${where}.durationMinutes`,
    problems
  );

  /** @type {Map<string, Result[]>} */
  const results = new Map();

  const resultFields =
    fields &&
    fieldsOf(fields.get("results"), null, `${where}.results`, problems);

  for (const [slug, entries] of resultFields ?? []) {
    const planned = routine?.exercises.find(
      (exercise) => exercise.slug === slug
    );

    const items = itemsOf(entries);

    if (planned === undefined) {
      problems.push(`${where}.results.${slug}: not an Exercise of its Routine`);
    } else if (items?.length === planned.sets) {
      results.set(
        slug,
        items.map((item, index) => {
          const at = `${where}.results.${slug}[${index}]`;
          const result = fieldsOf(item, ["reps", "weightKg"], at, problems);

          return {
            reps: readNumber(
              result?.get("reps"),
              { max: MAX_REPS, min: 1 },
              `${at}.reps`,
              problems
            ),
            weightKg: readKg(
              result?.get("weightKg"),
              loads.get(planned.load),
              `${at}.weightKg`,
              problems
            ),
          };
        })
      );
    } else {
      problems.push(
        `${where}.results.${slug}: not a list of ${planned.sets} results, one per set`
      );
    }
  }

  return {
    durationMinutes,
    minutesBeforeCapture: readNumber(
      fields?.get("minutesBeforeCapture"),
      { max: PLAN_AGE_DAYS * MINUTES_PER_DAY, min: durationMinutes + 1 },
      `${where}.minutesBeforeCapture`,
      problems
    ),
    results,
    routine: routineKey,
  };
};

/**
 * A rotation: one finished session per Routine, in the Plan's order, each
 * after the one before it, so the rotation is back at the Plan's first
 * Routine (a finish moves its Routine to the end) and the Plan shows its
 * Routines in their own order. All of it after the Plan was made.
 * @param {unknown} value The training file's `history`, or the Workout tab's.
 * @param {{loads: Map<string, Load>, plan: TrainingPlan, where: string}} context What it's checked against.
 * @param {string[]} problems Collects what's wrong.
 * @returns {FinishedSession[]} The sessions, oldest first.
 */
const readHistory = (value, { loads, plan, where }, problems) => {
  const items = itemsOf(value);

  if (items === null) {
    problems.push(`${where}: not a list of sessions`);

    return [];
  }

  const history = items.map((item, index) =>
    readSession(item, { loads, plan, where: `${where}[${index}]` }, problems)
  );

  const routines = history.map(({ routine }) => routine).join(", ");
  const rotation = plan.routines.map(({ key }) => key).join(", ");

  if (routines !== rotation) {
    problems.push(
      `${where}: the sessions' Routines are ${routines || "none"}, not one per Routine in the Plan's order (${rotation})`
    );
  }

  for (const [index, session] of history.entries()) {
    const next = history[index + 1];

    if (
      next &&
      session.minutesBeforeCapture - session.durationMinutes <=
        next.minutesBeforeCapture
    ) {
      problems.push(
        `${where}[${index + 1}]: starts before the session before it finishes`
      );
    }
  }

  return history;
};

/**
 * The bench press Scene's sets: how many are logged when it starts, the one
 * it logs, and the rest timer after it.
 * @param {Map<string, unknown> | null} fields The `benchPress` fields.
 * @param {{exercise: PlannedExercise | undefined, where: string}} context Its Exercise.
 * @param {string[]} problems Collects what's wrong.
 * @returns {{expectedLoggedSets: number, restRemainingSeconds: number, startingLoggedSets: number}} Its sets' state.
 */
const readBenchSets = (fields, { exercise, where }, problems) => {
  const sets = exercise?.sets ?? 1;

  const starting = fieldsOf(
    fields?.get("starting"),
    ["loggedSets"],
    `${where}.starting`,
    problems
  );

  const expected = fieldsOf(
    fields?.get("expected"),
    ["loggedSets", "restRemainingSeconds"],
    `${where}.expected`,
    problems
  );

  // Logged sets, the current one and a locked one after it.
  const startingLoggedSets = readNumber(
    starting?.get("loggedSets"),
    { max: Math.max(sets - 3, 0), min: 0 },
    `${where}.starting.loggedSets`,
    problems
  );

  const expectedLoggedSets = numberOf(expected?.get("loggedSets")) ?? 0;

  if (expectedLoggedSets !== startingLoggedSets + 1) {
    problems.push(
      `${where}.expected.loggedSets: the Scene logs exactly one set after the starting ones`
    );
  }

  return {
    expectedLoggedSets,
    restRemainingSeconds: readNumber(
      expected?.get("restRemainingSeconds"),
      { max: Math.max((exercise?.restSeconds ?? 1) - 1, 1), min: 1 },
      `${where}.expected.restRemainingSeconds`,
      problems
    ),
    startingLoggedSets,
  };
};

/**
 * The bench press Scene: an Exercise of a Routine, with the sets logged when
 * the Scene starts and the one set the Scene logs through the app, after which
 * the rest timer shows `restRemainingSeconds`. Its session started after the
 * history's last one finished.
 * @param {unknown} value The training file's `benchPress`.
 * @param {{history: FinishedSession[], plan: TrainingPlan}} context What it's checked against.
 * @param {string[]} problems Collects what's wrong.
 * @returns {BenchPress} The Scene's state.
 */
const readBenchPress = (value, { history, plan }, problems) => {
  const where = "training.benchPress";

  const fields = fieldsOf(
    value,
    [
      "exerciseSlug",
      "expected",
      "routine",
      "startedMinutesBeforeCapture",
      "starting",
    ],
    where,
    problems
  );

  const routineKey = textOf(fields?.get("routine")) ?? "";
  const exerciseSlug = textOf(fields?.get("exerciseSlug")) ?? "";

  const exercise = plan.routines
    .find(({ key }) => key === routineKey)
    ?.exercises.find(({ slug }) => slug === exerciseSlug);

  if (exercise === undefined) {
    problems.push(
      `${where}: ${JSON.stringify(exerciseSlug)} is not an Exercise of the Routine ${JSON.stringify(routineKey)}`
    );
  }

  // The rotation's next Routine is the Plan's first.
  if (routineKey !== plan.routines[0]?.key) {
    problems.push(
      `${where}.routine: ${JSON.stringify(routineKey)} is not the Plan's next Routine`
    );
  }

  const last = history.at(-1);
  const sets = exercise?.sets ?? 1;

  return {
    exerciseSlug,
    ...readBenchSets(fields, { exercise, where }, problems),
    routine: routineKey,
    startedMinutesBeforeCapture: readNumber(
      fields?.get("startedMinutesBeforeCapture"),
      {
        max: last
          ? Math.max(last.minutesBeforeCapture - last.durationMinutes - 1, 1)
          : 600,
        min: sets * MINUTES_PER_OPEN_SET + 1,
      },
      `${where}.startedMinutesBeforeCapture`,
      problems
    ),
  };
};

/**
 * @param {unknown} value The training file's `warmup`.
 * @param {string[]} problems Collects what's wrong.
 * @returns {string[]} Its Exercise slugs.
 */
const readWarmup = (value, problems) => {
  const where = "training.warmup";
  const fields = fieldsOf(value, ["exerciseSlugs"], where, problems);
  const items = itemsOf(fields?.get("exerciseSlugs"));

  if (items === null || items.length === 0) {
    problems.push(`${where}.exerciseSlugs: not a list of Exercise slugs`);

    return [];
  }

  const slugs = items.map((item, index) =>
    readSlug(item, `${where}.exerciseSlugs[${index}]`, problems)
  );

  if (new Set(slugs).size !== slugs.length) {
    problems.push(`${where}.exerciseSlugs: an Exercise listed twice`);
  }

  return slugs;
};

/**
 * An instant's minutes since the Monday 00:00 UTC before it.
 * @param {string} instant A UTC instant.
 * @returns {number} The minutes.
 */
const minutesIntoWeek = (instant) => {
  const date = new Date(instant);

  return (
    ((date.getUTCDay() + DAYS_PER_WEEK - 1) % DAYS_PER_WEEK) * MINUTES_PER_DAY +
    date.getUTCHours() * 60 +
    date.getUTCMinutes()
  );
};

/**
 * The Workout tab Scene: its own capture instant, after the other Scenes', so
 * This Week holds training. Its `history` is one more rotation, all of it in
 * the instant's own week and after the shared history, which is then last
 * week's. The Weekly streak can't be longer than the whole weeks since the
 * Plan was made.
 * @param {unknown} value The training file's `workoutTab`.
 * @param {{capturedAt: string, history: FinishedSession[], loads: Map<string, Load>, plan: TrainingPlan}} context What it's checked against.
 * @param {string[]} problems Collects what's wrong.
 * @returns {WorkoutTab} The Scene's day, sessions and streak.
 */
const readWorkoutTab = (
  value,
  { capturedAt: sharedInstant, history: earlier, loads, plan },
  problems
) => {
  const where = "training.workoutTab";

  const fields = fieldsOf(
    value,
    ["capturedAt", "history", "weeklyStreak"],
    where,
    problems
  );

  const capturedAt = textOf(fields?.get("capturedAt")) ?? "";

  const history = readHistory(
    fields?.get("history"),
    { loads, plan, where: `${where}.history` },
    problems
  );

  if (!INSTANT.test(capturedAt)) {
    problems.push(
      `${where}.capturedAt: ${JSON.stringify(fields?.get("capturedAt"))} is not a UTC instant`
    );

    return { capturedAt, history, weeklyStreak: 1 };
  }

  const minutesAfter =
    (Date.parse(capturedAt) - Date.parse(sharedInstant)) /
    (SECONDS_PER_MINUTE * 1000);

  const [first] = history;
  const last = earlier.at(-1);

  if (first && first.minutesBeforeCapture > minutesIntoWeek(capturedAt)) {
    problems.push(
      `${where}.history[0]: starts before the week of ${where}.capturedAt`
    );
  }

  if (
    first &&
    last &&
    minutesAfter - first.minutesBeforeCapture <=
      last.durationMinutes - last.minutesBeforeCapture
  ) {
    problems.push(
      `${where}.history[0]: starts before the last session of training.history finishes`
    );
  }

  return {
    capturedAt,
    history,
    weeklyStreak: readNumber(
      fields?.get("weeklyStreak"),
      {
        max: Math.max(
          Math.floor(
            (minutesAfter / MINUTES_PER_DAY + PLAN_AGE_DAYS) / DAYS_PER_WEEK
          ),
          1
        ),
        min: 1,
      },
      `${where}.weeklyStreak`,
      problems
    ),
  };
};

/**
 * Converting to pounds must keep every weight within the Public API's bound,
 * and every two different weights of an Exercise apart and in order: a target
 * above its Previous sets stays above them.
 * @param {Training} training The training.
 * @param {string[]} problems Collects what's wrong.
 */
const checkConversions = (training, problems) => {
  for (const routine of training.plan.routines) {
    for (const exercise of routine.exercises) {
      const load = training.units.loads.get(exercise.load);

      const kgs = new Set([
        exercise.weightKg,
        ...[...training.history, ...training.workoutTab.history].flatMap(
          (session) =>
            (session.results.get(exercise.slug) ?? []).map(
              ({ weightKg }) => weightKg
            )
        ),
      ]);

      for (const lower of kgs) {
        if (load && toLbs(lower, load) > MAX_WEIGHT) {
          problems.push(
            `training: ${exercise.slug}'s ${lower} kg is ${toLbs(lower, load)} lbs, over ${MAX_WEIGHT}`
          );
        }

        for (const kg of kgs) {
          if (load && lower < kg && toLbs(kg, load) <= toLbs(lower, load)) {
            problems.push(
              `training: ${exercise.slug}'s ${lower} kg and ${kg} kg aren't apart in lbs (${toLbs(lower, load)} and ${toLbs(kg, load)})`
            );
          }
        }
      }
    }
  }
};

/**
 * @param {unknown} value The parsed training file.
 * @param {string[]} problems Collects what's wrong.
 * @returns {Training | null} The training, when it's valid.
 */
const readTraining = (value, problems) => {
  const before = problems.length;

  const fields = fieldsOf(
    value,
    [
      "athlete",
      "benchPress",
      "capturedAt",
      "history",
      "plan",
      "units",
      "warmup",
      "workoutTab",
    ],
    "training",
    problems
  );

  if (fields === null) {
    return null;
  }

  const capturedAt = textOf(fields.get("capturedAt")) ?? "";

  if (!INSTANT.test(capturedAt)) {
    problems.push(
      `training.capturedAt: ${JSON.stringify(fields.get("capturedAt"))} is not a UTC instant`
    );
  }

  const units = readUnits(fields.get("units"), problems);
  const plan = readPlan(fields.get("plan"), units.loads, problems);

  const history = readHistory(
    fields.get("history"),
    { loads: units.loads, plan, where: "training.history" },
    problems
  );

  /** @type {Training} */
  const training = {
    athlete: readAthlete(fields.get("athlete"), problems),
    benchPress: readBenchPress(
      fields.get("benchPress"),
      { history, plan },
      problems
    ),
    capturedAt,
    history,
    plan,
    units,
    warmupSlugs: readWarmup(fields.get("warmup"), problems),
    workoutTab: readWorkoutTab(
      fields.get("workoutTab"),
      { capturedAt, history, loads: units.loads, plan },
      problems
    ),
  };

  if (problems.length === before) {
    checkConversions(training, problems);
  }

  return problems.length === before ? training : null;
};

// ---------------------------------------------------------------------------
// The language files.

/**
 * One Conversation's text, which must be translated: a language other than
 * English that still has the English text has missed it.
 * @param {unknown} value Parsed JSON value.
 * @param {{english: ConversationText | undefined, where: string}} context What it's checked against.
 * @param {string[]} problems Collects what's wrong.
 * @returns {ConversationText} The text.
 */
const readConversationText = (value, { english, where }, problems) => {
  const fields = fieldsOf(value, ["message", "reply"], where, problems);

  const text = {
    message: readText(
      fields?.get("message"),
      MAX_PLAN_TEXT_LENGTH,
      `${where}.message`,
      problems
    ),
    reply: readText(
      fields?.get("reply"),
      MAX_PLAN_TEXT_LENGTH,
      `${where}.reply`,
      problems
    ),
  };

  for (const field of /** @type {const} */ (["message", "reply"])) {
    if (english && text[field] === english[field]) {
      problems.push(`${where}.${field}: still the English text`);
    }
  }

  return text;
};

/**
 * One App language's text: exactly the Plan's Routines, every value
 * non-blank, the Routine names apart, and the Conversations translated.
 * @param {unknown} value The parsed language file.
 * @param {{english?: LanguageText, label: string, routineKeys: string[]}} context What it's checked against.
 * @param {string[]} problems Collects what's wrong.
 * @returns {LanguageText} The text.
 */
const readLanguage = (value, { english, label, routineKeys }, problems) => {
  const fields = fieldsOf(value, ["arnold", "plan"], label, problems);

  const plan =
    fields &&
    fieldsOf(
      fields.get("plan"),
      ["name", "routines"],
      `${label}: plan`,
      problems
    );

  const routines =
    plan &&
    fieldsOf(
      plan.get("routines"),
      routineKeys,
      `${label}: plan.routines`,
      problems
    );

  const routineNames = new Map(
    routineKeys.map((key) => [
      key,
      readText(
        routines?.get(key),
        MAX_PLAN_NAME_LENGTH,
        `${label}: plan.routines.${key}`,
        problems
      ),
    ])
  );

  if (new Set(routineNames.values()).size !== routineNames.size) {
    problems.push(`${label}: plan.routines: two Routines share a name`);
  }

  const arnold =
    fields &&
    fieldsOf(
      fields.get("arnold"),
      ["planProposal", "warmup"],
      `${label}: arnold`,
      problems
    );

  return {
    planName: readText(
      plan?.get("name"),
      MAX_PLAN_NAME_LENGTH,
      `${label}: plan.name`,
      problems
    ),
    planProposal: readConversationText(
      arnold?.get("planProposal"),
      {
        english: english?.planProposal,
        where: `${label}: arnold.planProposal`,
      },
      problems
    ),
    routineNames,
    warmup: readConversationText(
      arnold?.get("warmup"),
      { english: english?.warmup, where: `${label}: arnold.warmup` },
      problems
    ),
  };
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
 * The language files: one per App language, English first, since every other
 * one is compared with it, then the rest in Fitme's order.
 * @param {{contentDir: string, routineKeys: string[]}} context Where they are and the Routines they name.
 * @param {string[]} problems Collects what's wrong.
 * @returns {Map<string, LanguageText>} Each App language's text.
 */
const readLanguages = ({ contentDir, routineKeys }, problems) => {
  const dir = path.join(contentDir, "languages");
  /** @type {Set<string>} */
  const files = new Set();

  try {
    for (const file of fs.readdirSync(dir)) {
      // Dotfiles (.DS_Store) are the system's, never content.
      if (!String(file).startsWith(".")) {
        files.add(String(file));
      }
    }
  } catch {
    problems.push("languages: can't read the directory");
  }

  /** @type {Set<string>} */
  const supported = new Set(appLanguages);

  for (const file of files) {
    if (!(
      file.endsWith(".json") && supported.has(file.replace(JSON_FILE, ""))
    )) {
      problems.push(
        `languages/${file}: not an App language's content (expected <App language>.json)`
      );
    }
  }

  /** @type {Map<string, LanguageText>} */
  const languages = new Map();

  const order = [
    SOURCE_LANGUAGE,
    ...appLanguages.filter((language) => language !== SOURCE_LANGUAGE),
  ];

  for (const language of order) {
    const label = `languages/${language}.json`;

    if (files.has(`${language}.json`)) {
      const before = problems.length;

      const text = readLanguage(
        readJson(path.join(dir, `${language}.json`), label, problems),
        { english: languages.get(SOURCE_LANGUAGE), label, routineKeys },
        problems
      );

      if (problems.length === before) {
        languages.set(language, text);
      }
    } else {
      problems.push(`${label}: missing; every App language needs its content`);
    }
  }

  return languages;
};

/**
 * Reads and checks the content: the training file, and one language file for
 * each of Fitme's App languages, no more and no fewer.
 * @param {string} [contentDir] The content directory.
 * @returns {{content?: Content, problems: string[]}} The content, or the problems.
 */
export const readContent = (contentDir = DEFAULT_CONTENT_DIR) => {
  /** @type {string[]} */
  const problems = [];

  const training = readTraining(
    readJson(path.join(contentDir, "training.json"), "training.json", problems),
    problems
  );

  const languages = readLanguages(
    {
      contentDir,
      routineKeys: training?.plan.routines.map(({ key }) => key) ?? [],
    },
    problems
  );

  if (training === null || problems.length > 0) {
    return { problems };
  }

  return { content: { languages, training }, problems };
};

/**
 * The run plan's Scenes the content has to match: its own Scenes must be
 * there, and the bench press Scene must show the Exercise it describes.
 * @param {Content} content The content.
 * @param {PlanScene[]} scenes The run plan's Scenes.
 * @returns {string[]} What doesn't match.
 */
export const checkScenes = (content, scenes) => {
  /** @type {string[]} */
  const problems = [];

  for (const id of [
    BENCH_PRESS_SCENE,
    PLAN_PROPOSAL_SCENE,
    WARMUP_SCENE,
    WORKOUT_TAB_SCENE,
  ]) {
    if (!scenes.some((scene) => scene.id === id)) {
      problems.push(`content: the Scene "${id}" isn't in the run plan`);
    }
  }

  const bench = scenes.find((scene) => scene.id === BENCH_PRESS_SCENE);
  const slug = content.training.benchPress.exerciseSlug;

  if (bench && bench.exerciseSlug !== slug) {
    problems.push(
      `content: the Scene "${BENCH_PRESS_SCENE}" shows ${JSON.stringify(bench.exerciseSlug)}, its content ${JSON.stringify(slug)}`
    );
  }

  return problems;
};

// ---------------------------------------------------------------------------
// Building a Scene's snapshot.

/**
 * A stable uuid-shaped id for one thing of the content, the same on every run.
 * @param {...string} parts What it identifies.
 * @returns {string} The id.
 */
const idFor = (...parts) => {
  const hex = crypto
    .createHash("sha256")
    .update(`fitme-marketing:${parts.join("/")}`)
    .digest("hex");

  const variant = "89ab"[Number.parseInt(hex.slice(16, 17), 16) % 4] ?? "8";

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `${variant}${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join("-");
};

/**
 * @param {string} capturedAt The capture instant.
 * @param {number} minutes Minutes before it.
 * @returns {string} The instant that long before the capture.
 */
const minutesBefore = (capturedAt, minutes) =>
  new Date(
    Date.parse(capturedAt) - minutes * SECONDS_PER_MINUTE * 1000
  ).toISOString();

/**
 * @template T The type of the value.
 * @param {T} value Any value.
 * @returns {T} The same value, frozen all the way down.
 */
const deepFreeze = (value) => {
  if (value instanceof Object) {
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }

    Object.freeze(value);
  }

  return value;
};

/**
 * How a capture's region shows the athlete's numbers.
 * @param {Training} training The training.
 * @param {string} region The capture's region.
 * @returns {{toUnit: (kg: number, loadName: string) => number, units: SnapshotUnits}} The units and the weight in them.
 */
const unitsFor = (training, region) => {
  const system = training.units.regions.get(region) ?? training.units.default;
  const metric = system === "metric";

  return {
    toUnit: (kg, loadName) => {
      const load = training.units.loads.get(loadName);

      return metric || load === undefined ? kg : toLbs(kg, load);
    },
    units: {
      height: metric ? "cm" : "in",
      measurement_system: system,
      weight: metric ? "kg" : "lbs",
    },
  };
};

/**
 * The saved Plan, as `GET /v1/plans/{id}` answers it.
 * @param {{text: LanguageText, toUnit: (kg: number, loadName: string) => number, training: Training, weightUnit: string}} context What it's built from.
 * @returns {SavedPlan} The Plan.
 */
const savedPlan = ({ text, toUnit, training, weightUnit }) => {
  const madeAt = minutesBefore(
    training.capturedAt,
    PLAN_AGE_DAYS * MINUTES_PER_DAY
  );

  return {
    created_at: madeAt,
    description: null,
    experience_level: training.plan.experienceLevel,
    frequency: training.plan.frequency,
    goal: training.plan.goal,
    id: idFor("plan"),
    is_active: true,
    name: text.planName,
    note: null,
    place: training.plan.place,
    routines: training.plan.routines.map((routine, routineIndex) => ({
      description: "",
      exercises: routine.exercises.map((exercise, exerciseIndex) => ({
        exercise_slug: exercise.slug,
        id: idFor("plan", routine.key, exercise.slug),
        order: exerciseIndex + 1,
        sets: Array.from({ length: exercise.sets }, (_, setIndex) => ({
          id: idFor("plan", routine.key, exercise.slug, String(setIndex + 1)),
          order: setIndex + 1,
          reps_recommended: exercise.reps,
          rest_recommended: exercise.restSeconds,
          weight_recommended: toUnit(exercise.weightKg, exercise.load),
        })),
      })),
      id: idFor("plan", routine.key),
      name: text.routineNames.get(routine.key) ?? routine.key,
      order: routineIndex + 1,
    })),
    updated_at: madeAt,
    weight_unit: weightUnit,
    workout_duration: training.plan.workoutDuration,
  };
};

/**
 * The saved Plan as `propose_plan`'s new-Plan input (ADR 0027): its details
 * and every Routine, Exercise and set with no ids, in the same units, so the
 * proposal and the Plan it saves are the same Plan.
 * @param {SavedPlan} plan The saved Plan.
 * @returns {Record<string, unknown>} The proposal's input.
 */
export const proposalOf = (plan) => ({
  details: {
    experience_level: plan.experience_level,
    frequency: plan.frequency,
    goal: plan.goal,
    name: plan.name,
    place: plan.place,
    workout_duration: plan.workout_duration,
  },
  routines: plan.routines.map((routine) => ({
    description: "",
    exercises: routine.exercises.map((exercise) => ({
      exercise_slug: exercise.exercise_slug,
      sets: exercise.sets.map((set) => ({
        reps_recommended: set.reps_recommended,
        rest_recommended: set.rest_recommended,
        weight_recommended: set.weight_recommended,
      })),
    })),
    name: routine.name,
  })),
});

/**
 * An Exercise's Previous sets (ADR 0025): the positive-rep sets, numbered by
 * position, of the same slug in the latest of `earlier` that has one, a
 * bodyweight set's weight `null`.
 * @param {WorkoutSession[]} earlier The sessions before, oldest first.
 * @param {string} slug The Exercise slug.
 * @returns {PreviousSet[]} Its Previous sets.
 */
const previousSetsOf = (earlier, slug) => {
  for (let index = earlier.length - 1; index >= 0; index -= 1) {
    const session = earlier[index];

    const sets = (
      session?.exercises.find((exercise) => exercise.exercise_slug === slug)
        ?.sets ?? []
    ).filter((set) => (set.reps_completed ?? 0) > 0);

    if (sets.length > 0) {
      return sets.map((set, position) => ({
        number: position + 1,
        reps_completed: set.reps_completed ?? 0,
        weight_completed: set.weight_completed || null,
      }));
    }
  }

  return [];
};

/**
 * A history's finished sessions, oldest first, as
 * `GET /v1/workout-sessions/{id}` answers them, each one's sets logged evenly
 * through it and its Exercises with the Previous sets the sessions before it
 * give.
 * @param {{capturedAt: string, earlier?: WorkoutSession[], history: FinishedSession[], idScope: string, plan: SavedPlan, toUnit: (kg: number, loadName: string) => number, training: Training}} context What it's built from: the history with the instant it counts back from, the sessions before it and what its ids start with.
 * @returns {WorkoutSession[]} The history's sessions, without the earlier ones.
 */
const finishedSessionsOf = ({
  capturedAt,
  earlier = [],
  history,
  idScope,
  plan,
  toUnit,
  training,
}) => {
  /** @type {WorkoutSession[]} */
  const sessions = [];

  for (const [index, session] of history.entries()) {
    const routineIndex = training.plan.routines.findIndex(
      ({ key }) => key === session.routine
    );

    const exercises = training.plan.routines[routineIndex]?.exercises ?? [];
    const setCount = exercises.reduce((sum, { sets }) => sum + sets, 0);
    const minutesPerSet = session.durationMinutes / (setCount + 1);
    let logged = 0;

    sessions.push({
      exercises: exercises.map((exercise, exerciseIndex) => {
        const results =
          session.results.get(exercise.slug) ??
          Array.from({ length: exercise.sets }, () => ({
            reps: exercise.reps,
            weightKg: exercise.weightKg,
          }));

        return {
          exercise_slug: exercise.slug,
          id: idFor(idScope, String(index), "exercise", exercise.slug),
          order: exerciseIndex + 1,
          previous_sets: previousSetsOf(
            [...earlier, ...sessions],
            exercise.slug
          ),
          sets: results.map((result, setIndex) => {
            logged += 1;

            return {
              id: idFor(
                idScope,
                String(index),
                "set",
                exercise.slug,
                String(setIndex + 1)
              ),
              logged_at: minutesBefore(
                capturedAt,
                session.minutesBeforeCapture -
                  Math.round(logged * minutesPerSet)
              ),
              note: null,
              order: setIndex + 1,
              reps_completed: result.reps,
              reps_recommended: exercise.reps,
              rest_recommended: exercise.restSeconds,
              weight_completed: toUnit(result.weightKg, exercise.load),
              weight_recommended: toUnit(exercise.weightKg, exercise.load),
            };
          }),
        };
      }),
      finished_at: minutesBefore(
        capturedAt,
        session.minutesBeforeCapture - session.durationMinutes
      ),
      id: idFor(idScope, String(index), "session"),
      personal_records: [],
      plan: { id: plan.id, name: plan.name },
      routine: {
        id: plan.routines[routineIndex]?.id ?? "",
        name: plan.routines[routineIndex]?.name ?? "",
      },
      started_at: minutesBefore(capturedAt, session.minutesBeforeCapture),
      status: "finished",
      weight_unit: plan.weight_unit,
    });
  }

  return sessions;
};

/**
 * The bench press Scene's open Workout Session at its starting state, and
 * the state the Scene expects once it has logged the next set through the
 * app: the sets logged, the current one, the locked ones after it and the
 * rest timer.
 * @param {{history: WorkoutSession[], plan: SavedPlan, training: Training}} context What it's built from.
 * @returns {{openSession: WorkoutSession, state: WorkoutSessionExerciseState}} The open session and the Scene's states.
 */
const benchPressOf = ({ history, plan, training }) => {
  const bench = training.benchPress;

  const routineIndex = training.plan.routines.findIndex(
    ({ key }) => key === bench.routine
  );

  const planned = training.plan.routines[routineIndex]?.exercises ?? [];
  const planRoutine = plan.routines[routineIndex];
  const sessionId = idFor("open", "session", bench.routine);

  const exercises = (planRoutine?.exercises ?? []).map(
    (exercise, exerciseIndex) => {
      const logged =
        exercise.exercise_slug === bench.exerciseSlug
          ? bench.startingLoggedSets
          : 0;

      return {
        exercise_slug: exercise.exercise_slug,
        id: idFor("open", "exercise", exercise.exercise_slug),
        order: exerciseIndex + 1,
        previous_sets: previousSetsOf(history, exercise.exercise_slug),
        sets: exercise.sets.map((set, setIndex) => ({
          id: idFor(
            "open",
            "set",
            exercise.exercise_slug,
            String(setIndex + 1)
          ),
          logged_at:
            setIndex < logged
              ? minutesBefore(
                  training.capturedAt,
                  bench.startedMinutesBeforeCapture -
                    MINUTES_PER_OPEN_SET * (setIndex + 1)
                )
              : null,
          note: null,
          order: set.order,
          reps_completed: setIndex < logged ? set.reps_recommended : null,
          reps_recommended: set.reps_recommended,
          rest_recommended: set.rest_recommended,
          weight_completed: setIndex < logged ? set.weight_recommended : null,
          weight_recommended: set.weight_recommended,
        })),
      };
    }
  );

  const benchExercise = exercises.find(
    ({ exercise_slug }) => exercise_slug === bench.exerciseSlug
  );

  const sets = benchExercise?.sets ?? [];

  /**
   * The first `count` sets, logged at their targets.
   * @param {number} count How many.
   * @returns {LoggedSet[]} The logged sets.
   */
  const loggedSets = (count) =>
    sets.slice(0, count).map((set) => ({
      number: set.order,
      reps: set.reps_recommended,
      weight: set.weight_recommended,
    }));

  return {
    openSession: {
      exercises,
      finished_at: null,
      id: sessionId,
      personal_records: [],
      plan: { id: plan.id, name: plan.name },
      routine: { id: planRoutine?.id ?? "", name: planRoutine?.name ?? "" },
      started_at: minutesBefore(
        training.capturedAt,
        bench.startedMinutesBeforeCapture
      ),
      status: "in_progress",
      weight_unit: plan.weight_unit,
    },
    state: {
      exerciseSlug: bench.exerciseSlug,
      expected: {
        currentSet: bench.expectedLoggedSets + 1,
        inactiveSets: sets
          .slice(bench.expectedLoggedSets + 1)
          .map((set) => set.order),
        loggedSets: loggedSets(bench.expectedLoggedSets),
        rest: {
          durationSeconds:
            planned.find(({ slug }) => slug === bench.exerciseSlug)
              ?.restSeconds ?? 0,
          remainingSeconds: bench.restRemainingSeconds,
        },
      },
      id: benchExercise?.id ?? "",
      logs: loggedSets(bench.expectedLoggedSets).slice(
        bench.startingLoggedSets
      ),
      routineId: planRoutine?.id ?? "",
      starting: { loggedSets: loggedSets(bench.startingLoggedSets) },
      workoutSessionId: sessionId,
    },
  };
};

/**
 * Builds one Scene's snapshot in one App language: the same athlete, Plan and
 * history in every Scene (the Workout tab's goes on for another week), in the units of the capture's region, plus the
 * Scene's own state. Fresh objects on every call, so no two Scenes share any.
 * @param {Content} content The content.
 * @param {Capture} capture One capture of the run plan.
 * @returns {Snapshot} The snapshot, without the athlete's email.
 */
export const sceneSnapshot = (content, capture) => {
  const { training } = content;
  const text = content.languages.get(capture.appLanguage);
  const region = FOLDER_REGION.exec(capture.folder)?.groups?.region;

  if (text === undefined) {
    throw new ContentError([
      `content: no text for the App language ${JSON.stringify(capture.appLanguage)}`,
    ]);
  }

  if (region === undefined) {
    throw new ContentError([
      `content: the folder ${JSON.stringify(capture.folder)} names no region`,
    ]);
  }

  const { toUnit, units } = unitsFor(training, region);
  const metric = units.weight === "kg";
  const plan = savedPlan({ text, toUnit, training, weightUnit: units.weight });

  const history = finishedSessionsOf({
    capturedAt: training.capturedAt,
    history: training.history,
    idScope: "history",
    plan,
    toUnit,
    training,
  });

  /** @type {Snapshot} */
  const snapshot = {
    appLanguage: capture.appLanguage,
    athlete: {
      first_name: training.athlete.firstName,
      last_name: training.athlete.lastName,
    },
    capturedAt: training.capturedAt,
    exerciseNotes: [],
    folder: capture.folder,
    plan,
    profile: {
      age: training.athlete.age,
      gender: training.athlete.gender,
      height: metric
        ? training.athlete.heightCm
        : Math.round(training.athlete.heightCm * CM_TO_IN),
      measurement_system: units.measurement_system,
      units: { height: units.height, weight: units.weight },
      weight: metric
        ? training.athlete.weightKg
        : Math.round(training.athlete.weightKg * KG_TO_LBS),
    },
    region,
    scene: capture.scene,
    units,
    workoutSessions: history,
  };

  if (capture.scene === BENCH_PRESS_SCENE) {
    const { openSession, state } = benchPressOf({ history, plan, training });
    snapshot.workoutSessions.push(openSession);
    snapshot.workoutSessionExercise = state;
  } else if (capture.scene === PLAN_PROPOSAL_SCENE) {
    snapshot.conversation = {
      reply: text.planProposal.reply,
      toolCalls: [
        {
          input: proposalOf(
            savedPlan({ text, toUnit, training, weightUnit: units.weight })
          ),
          toolCallId: idFor(
            "conversation",
            PLAN_PROPOSAL_SCENE,
            "propose_plan"
          ),
          toolName: "propose_plan",
        },
      ],
      userMessage: text.planProposal.message,
    };
  } else if (capture.scene === WARMUP_SCENE) {
    snapshot.conversation = {
      reply: text.warmup.reply,
      // One result per Exercise: a result naming two draws a list card.
      toolCalls: training.warmupSlugs.map((slug) => ({
        input: { exercise_slugs: [slug] },
        output: { exercise_slugs: [slug] },
        toolCallId: idFor("conversation", WARMUP_SCENE, slug),
        toolName: "show_exercises",
      })),
      userMessage: text.warmup.message,
    };
  } else if (capture.scene === WORKOUT_TAB_SCENE) {
    // Later the same week: the shared history is last week's, and one more
    // rotation since has Upper A next again, the Plan in its own order.
    const { workoutTab } = training;
    snapshot.capturedAt = workoutTab.capturedAt;
    snapshot.weeklyStreak = workoutTab.weeklyStreak;
    snapshot.workoutSessions.push(
      ...finishedSessionsOf({
        capturedAt: workoutTab.capturedAt,
        earlier: [...history],
        history: workoutTab.history,
        idScope: WORKOUT_TAB_SCENE,
        plan,
        toUnit,
        training,
      })
    );
  }

  return snapshot;
};

/**
 * The public loader: one Scene's snapshot in one App language, with the
 * athlete's email, which is supplied at run time and never stored. Every call
 * reads the content afresh and answers a new, frozen snapshot.
 * @param {Capture} capture One capture of the run plan.
 * @param {{contentDir?: string, email: string}} options The email, and the content to read.
 * @returns {Snapshot} The snapshot.
 */
export const loadSceneContent = (capture, { contentDir, email }) => {
  if (!EMAIL.test(email)) {
    throw new ContentError(["email: not an email address"]);
  }

  const { content, problems } = readContent(contentDir);

  if (content === undefined) {
    throw new ContentError(problems);
  }

  const snapshot = sceneSnapshot(content, capture);
  snapshot.athlete.email = email;

  return deepFreeze(snapshot);
};

/**
 * The Exercises each Scene shows beyond its own `exerciseSlug`, as
 * `node scripts/marketing-library.mjs prepare --requests` reads them: the
 * Plan's for the Scenes drawing it (the Plan screen, the Workout tab, its
 * Routine cards under the bench press, the Plan Proposal's Routines) and the
 * warmup's two Exercises. Derived from the content, so the snapshot never
 * keeps a list of its own.
 * @param {Training} training The training content.
 * @returns {Record<string, {thumbnails: string[]}>} By Scene id.
 */
export const libraryRequests = (training) => {
  const planSlugs = [
    ...new Set(
      training.plan.routines.flatMap(({ exercises }) =>
        exercises.map(({ slug }) => slug)
      )
    ),
  ];

  return {
    [BENCH_PRESS_SCENE]: { thumbnails: planSlugs },
    [PLAN_DETAIL_SCENE]: { thumbnails: planSlugs },
    [PLAN_PROPOSAL_SCENE]: { thumbnails: planSlugs },
    [WARMUP_SCENE]: { thumbnails: [...new Set(training.warmupSlugs)] },
    [WORKOUT_TAB_SCENE]: { thumbnails: planSlugs },
  };
};

// ---------------------------------------------------------------------------
// The command line.

/**
 * The run plan, as marketing-screenshots.mjs prints it.
 * @param {string[]} args Its arguments after `plan`.
 * @returns {{plan?: {captures: Capture[], scenes: PlanScene[]}, problems: string[]}} The plan, or the problems.
 */
const runPlan = (args) => {
  const result = spawnSync(process.execPath, [PLAN_SCRIPT, "plan", ...args], {
    encoding: "utf-8",
  });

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

  /** @type {string[]} */
  const problems = [];
  const fields = fieldsOf(printed, null, "the run plan", problems);

  return {
    plan: {
      captures: (itemsOf(fields?.get("captures")) ?? []).map((item) => {
        const capture = fieldsOf(
          item,
          null,
          "the run plan's capture",
          problems
        );

        return {
          appLanguage: textOf(capture?.get("appLanguage")) ?? "",
          folder: textOf(capture?.get("folder")) ?? "",
          scene: textOf(capture?.get("scene")) ?? "",
        };
      }),
      scenes: (itemsOf(fields?.get("scenes")) ?? []).map((item) => {
        const scene = fieldsOf(item, null, "the run plan's Scene", problems);
        const exerciseSlug = textOf(scene?.get("exerciseSlug"));

        /** @type {PlanScene} */
        const planScene = {
          description: textOf(scene?.get("description")) ?? "",
          id: textOf(scene?.get("id")) ?? "",
        };

        if (exerciseSlug !== undefined) {
          planScene.exerciseSlug = exerciseSlug;
        }

        return planScene;
      }),
    },
    problems,
  };
};

/** @param {string[]} problems What's wrong. */
const report = (problems) => {
  for (const problem of new Set(problems)) {
    console.error(problem);
  }
};

/**
 * @param {string[]} args Command arguments.
 * @returns {{command: "check" | "requests" | "show", config?: string, content?: string, language?: string, scene?: string} | null} The command, when it's a usable one.
 */
const parseCommand = (args) => {
  try {
    const { positionals, values } = parseArgs({
      allowPositionals: true,
      args,
      options: {
        config: { type: "string" },
        content: { type: "string" },
        language: { type: "string" },
        scene: { type: "string" },
      },
    });

    const [command] = positionals;

    const filtered =
      values.scene !== undefined || values.language !== undefined;

    if (
      positionals.length === 1 &&
      (command === "check" || command === "requests") &&
      !filtered
    ) {
      return { ...values, command };
    }

    if (
      positionals.length === 1 &&
      command === "show" &&
      values.scene &&
      values.language &&
      !`${values.scene}${values.language}`.includes(",")
    ) {
      return { ...values, command };
    }
  } catch {
    // An unknown or malformed option is a usage error.
  }

  return null;
};

/**
 * Every capture's snapshot, checked against the full run plan: content
 * missing in any App language stops every run, a selective one too.
 * @param {{all: {captures: Capture[], scenes: PlanScene[]}, chosen: Capture[], content: Content}} context The full plan, the captures asked for and the content.
 * @returns {{problems: string[], snapshots: Snapshot[]}} The chosen snapshots, or the problems.
 */
const snapshotsFor = ({ all, chosen, content }) => {
  const problems = checkScenes(content, all.scenes);

  for (const capture of all.captures) {
    try {
      sceneSnapshot(content, capture);
    } catch (error) {
      problems.push(
        ...(error instanceof ContentError ? error.problems : [String(error)])
      );
    }
  }

  return {
    problems,
    snapshots:
      problems.length > 0
        ? []
        : chosen.map((capture) => sceneSnapshot(content, capture)),
  };
};

/** @param {string[]} args Command arguments. */
const main = (args) => {
  const command = parseCommand(args);

  if (command === null) {
    console.error(USAGE);

    return 2;
  }

  const configArgs =
    command.config === undefined ? [] : ["--config", command.config];

  const all = runPlan(configArgs);

  const chosen =
    command.command === "show"
      ? runPlan([
          ...configArgs,
          "--scenes",
          command.scene ?? "",
          "--languages",
          command.language ?? "",
        ])
      : all;

  const { content, problems } = readContent(command.content);

  if (
    all.plan === undefined ||
    chosen.plan === undefined ||
    content === undefined
  ) {
    report([
      ...all.problems,
      ...(chosen === all ? [] : chosen.problems),
      ...problems,
    ]);

    return 1;
  }

  const result = snapshotsFor({
    all: all.plan,
    chosen: chosen.plan.captures,
    content,
  });

  if (result.problems.length > 0) {
    report(result.problems);

    return 1;
  }

  if (command.command === "requests") {
    console.log(JSON.stringify(libraryRequests(content.training), null, 2));
  } else {
    console.log(
      command.command === "show"
        ? JSON.stringify(result.snapshots[0], null, 2)
        : `${result.snapshots.length} captures have their content`
    );
  }

  return 0;
};

if (process.argv[1] === import.meta.filename) {
  process.exitCode = main(process.argv.slice(2));
}
