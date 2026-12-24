export const goals = [
  "muscle-gain",
  "fat-loss",
  "recomposition",
  "strength-performance",
  "general-health-fitness",
] as const;

export type Goal = (typeof goals)[number];

export const places = ["gym", "home"] as const;

export type Place = (typeof places)[number];

export const experienceLevels = [
  "beginner",
  "intermediate",
  "advanced",
] as const;

export type ExperienceLevel = (typeof experienceLevels)[number];

export const genders = ["male", "female"] as const;

export type Gender = (typeof genders)[number];

export const measurementSystems = ["metric", "us", "uk"] as const;

export type MeasurementSystem = (typeof measurementSystems)[number];

/**
 * The muscle groups the old Library tagged Exercises with, before `muscleGroups`
 * replaced them (ADR 0022). Kept only for what still names them: the mobile
 * app's Muscle Map and choice labels, and `@fitme/i18n`'s check of the
 * catalogs' `choices`.
 */
export const legacyMuscleGroups = [
  "chest",
  "back",
  "shoulders",
  "biceps",
  "triceps",
  "forearms",
  "abs",
  "obliques",
  "quadriceps",
  "hamstrings",
  "glutes",
  "calves",
  "traps",
  "lats",
  "lower-back",
  "cardio",
  "full-body",
] as const;

export type LegacyMuscleGroup = (typeof legacyMuscleGroups)[number];

/**
 * The Equipment the old Library tagged Exercises with, before `equipment`
 * replaced it (GLOSSARY.md: Equipment; ADR 0022). `bodyweight` meant an
 * Exercise needs no gear. Kept only for what still names it: the mobile app's
 * choice labels and `@fitme/i18n`'s check of the catalogs' `choices`.
 */
export const legacyEquipment = [
  "barbell",
  "dumbbell",
  "cable",
  "machine",
  "smith_machine",
  "bench",
  "pull_up_bar",
  "landmine",
  "bodyweight",
] as const;

export type LegacyEquipment = (typeof legacyEquipment)[number];

/**
 * The Library's Muscle groups (GLOSSARY.md: Muscle group; ADR 0022), MoveKit's
 * list: the bundle schema, the Public API, MCP, Arnold and the mobile app's
 * filters all read this one.
 */
export const muscleGroups = [
  "chest",
  "back",
  "shoulders",
  "biceps",
  "triceps",
  "forearms",
  "core",
  "traps",
  "lower-back",
  "glutes",
  "quadriceps",
  "hamstrings",
  "adductors",
  "calves",
  "tibialis",
  "neck",
] as const;

export type MuscleGroup = (typeof muscleGroups)[number];

/**
 * The Library's Equipment (GLOSSARY.md: Equipment; ADR 0022), MoveKit's list:
 * the gear an Exercise needs. `bodyweight` means the body is the load, not that
 * nothing else is needed. The bundle schema, the Public API, MCP, Arnold and
 * the mobile app's filters all read this one.
 */
export const equipment = [
  "bodyweight",
  "dumbbell",
  "barbell",
  "machine",
  "cable",
  "kettlebell",
  "band",
  "bench",
  "pull_up_bar",
  "parallel_bars",
  "bicycle",
  "weight_plate",
  "box",
  "stability_ball",
  "backpack",
  "medicine_ball",
  "sled",
  "towel",
  "trx",
  "battle_ropes",
  "dowel",
  "slider",
  "foam_roller",
  "wrist_roller",
] as const;

export type Equipment = (typeof equipment)[number];

/** The Library's movement patterns (ADR 0022), MoveKit's list. */
export const movementPatterns = [
  "isolation",
  "push",
  "pull",
  "hinge",
  "squat",
  "mobility",
  "cardio",
  "core",
  "lunge",
  "plyometric",
  "rotation",
  "stretch",
  "hip_abduction",
  "carry",
] as const;

export type MovementPattern = (typeof movementPatterns)[number];

/**
 * How hard an Exercise is to learn and perform (GLOSSARY.md: Difficulty; ADR
 * 0022). Not the User's `experienceLevels`, though the ids match.
 */
export const difficulties = ["beginner", "intermediate", "advanced"] as const;

export type Difficulty = (typeof difficulties)[number];

/** The languages Fitme speaks to a User in (GLOSSARY.md: App language). */
export const appLanguages = [
  "en",
  "uk",
  "es",
  "ca",
  "fr",
  "de",
  "it",
  "pt-BR",
  "pt-PT",
  "pl",
  "zh-Hans",
  "zh-Hant",
  "ja",
  "ko",
  "nl",
] as const;

export type AppLanguage = (typeof appLanguages)[number];

/** The App language for every device language Fitme doesn't support. */
export const defaultAppLanguage: AppLanguage = "en";

export const isAppLanguage = (value: unknown): value is AppLanguage =>
  appLanguages.some((language) => language === value);

const TRADITIONAL_CHINESE_REGIONS = new Set(["tw", "hk", "mo"]);

const languageFromTag = (tag: string): AppLanguage | undefined => {
  const [language, scriptOrRegion, regionAfterScript] = tag
    .replaceAll("_", "-")
    .toLowerCase()
    .split("-");

  const region =
    scriptOrRegion?.length === 4 ? regionAfterScript : scriptOrRegion;

  if (language === "pt") {
    return region === "pt" ? "pt-PT" : "pt-BR";
  }

  if (language === "zh") {
    if (scriptOrRegion === "hans") {
      return "zh-Hans";
    }

    return scriptOrRegion === "hant" ||
      TRADITIONAL_CHINESE_REGIONS.has(region ?? "")
      ? "zh-Hant"
      : "zh-Hans";
  }

  return isAppLanguage(language) ? language : undefined;
};

/**
 * The App language for a device's preferred languages (BCP 47 tags, most
 * preferred first): the first supported language (`uk-UA` → `uk`), or the
 * default. Portuguese follows its region (Brazilian without Portugal);
 * Chinese follows an explicit script, then TW/HK/MO for Traditional,
 * otherwise Simplified. No language stands in for another, so
 * Russian gets English. Walking the list in order matches how iOS and
 * Android pick an app's bundle language.
 */
export const resolveAppLanguage = (
  preferredLanguages: readonly string[]
): AppLanguage => {
  for (const tag of preferredLanguages) {
    const language = languageFromTag(tag);

    if (language) {
      return language;
    }
  }

  return defaultAppLanguage;
};

export interface Identifiable {
  id: string;
}

/**
 * Every table carrying `created_at` / `updated_at` has them nullable
 * (`database.types.ts`), so a row can come back without either.
 */
export interface Timestamped {
  created_at: string | null;
  updated_at: string | null;
}

export type Model = Identifiable & Timestamped;

export type Profile = Model & {
  // User id (JWT sub claim)
  user_id: string;
  gender: Gender;
  age: number;
  height: number;
  weight: number;
  measurement_system: MeasurementSystem;
};

export type Plan = Model & {
  // User id (JWT sub claim)
  user_id: string;
  /** `plans.name` is nullable, so a Plan can carry `null`. */
  name: string | null;
  /** `plans.description` is nullable, so a Plan can carry `null`. */
  description: string | null;
  /** Unset on a Plan built by hand (ADR 0017): it isn't shown. */
  goal: Goal | null;
  /** Unset on a Plan built by hand (ADR 0017): it isn't shown. */
  place: Place | null;
  frequency: number;
  /** Unset on a Plan built by hand (ADR 0017): it isn't shown. */
  experience_level: ExperienceLevel | null;
  /** Minutes, unset on a Plan built by hand (ADR 0017): it isn't shown. */
  workout_duration: number | null;
  /** `plans.note` is nullable: a Plan without a note carries `null`. */
  note: string | null;
  is_active: boolean;
  /** Its Routines, in rotation order (ADR 0029). */
  routines: Routine[];
};

/** One of a Plan's training days (ADR 0029). The training itself is a `Workout`. */
export type Routine = Model & {
  plan_id: string;
  plan: Plan;
  name: string;
  description: string;
  order: number;
  exercises: RoutineExercise[];
};

/** An Exercise in a Routine, with its planned sets. */
export type RoutineExercise = Model & {
  routine_id: string;
  routine: Routine;
  /** The Exercise, by its Exercise slug: details come from the Library. */
  exercise_slug: string;
  order: number;
  sets: RoutineExerciseSet[];
};

/** A planned set of a Routine Exercise. */
export type RoutineExerciseSet = Model & {
  routine_exercise_id: string;
  order: number;
  reps_recommended: number;
  weight_recommended: number;
  rest_recommended: number;
};

/** The training a User does, usually from a Routine (ADR 0036). */
export type Workout = Model & {
  routine_id: string | null;
  plan_id: string | null;
  user_id: string;
  started_at: string;
  /** `null` while the Workout is open. */
  finished_at: string | null;
  exercises: WorkoutExercise[];
  /** The Routine it was started from, `null` once that is gone. */
  routine: Routine | null;
};

/** An Exercise in a Workout, with its sets. */
export type WorkoutExercise = Model & {
  workout_id: string;
  /** The Exercise, by its Exercise slug: details come from the Library. */
  exercise_slug: string;
  order: number;
  sets: WorkoutExerciseSet[];
};

/** A set of a Workout Exercise: its targets and its logged result. */
export type WorkoutExerciseSet = Model & {
  workout_exercise_id: string;
  order: number;
  reps_recommended: number | null;
  weight_recommended: number | null;
  rest_recommended: number | null;
  reps_completed: number | null;
  weight_completed: number | null;
  logged_at: string | null;
};

export interface PlanData {
  description: string;
  /** Optional (ADR 0017): left out or `null`, the Plan has none. */
  experience_level?: ExperienceLevel | null;
  frequency: number;
  /** Optional (ADR 0017): left out or `null`, the Plan has none. */
  goal?: Goal | null;
  name: string;
  note?: string;
  /** Optional (ADR 0017): left out or `null`, the Plan has none. */
  place?: Place | null;
  /** Minutes, optional (ADR 0017): left out or `null`, the Plan has none. */
  workout_duration?: number | null;
  routines: RoutineData[];
}

export interface RoutineData {
  description: string;
  exercises: RoutineExerciseData[];
  name: string;
  order: number;
}

export interface RoutineExerciseData {
  exercise_slug: string;
  order: number;
  sets: RoutineExerciseSetData[];
}

export interface RoutineExerciseSetData {
  order: number;
  reps_recommended: number;
  rest_recommended: number;
  weight_recommended: number;
}

export interface RoutineExerciseInput {
  exercise_slug: string;
  sets: RoutineExerciseSetInput[];
}

export type RoutineExerciseSetInput = Omit<RoutineExerciseSetData, "order">;

/**
 * Models Arnold can run on, by their Vercel AI Gateway id
 * (`<creator>/<model>`), the only list: `apps/arnold` rejects any id outside
 * it, except the retired ids it still runs on their successor. One medium
 * model per creator, each taking images (Attachments, ADR 0018).
 */
export const arnoldModels = [
  {
    id: "openai/gpt-6.1-terra",
    label: "GPT-6.1 Terra",
  },
  {
    id: "anthropic/claude-sonnet-5.6",
    label: "Claude Sonnet 5.6",
  },
  {
    id: "google/gemini-helium",
    label: "Gemini Helium",
  },
  {
    id: "spacexai/grok-4.7",
    label: "Grok 4.7",
  },
] as const satisfies readonly {
  id: `${string}/${string}`;
  label: string;
}[];

export type ArnoldModel = (typeof arnoldModels)[number];

export type ArnoldModelId = ArnoldModel["id"];

export const defaultArnoldModelId: ArnoldModelId = "openai/gpt-6.1-terra";

/** The RevenueCat entitlement that makes a User Pro (and unlocks Arnold). */
export const proEntitlement = "Fitme Pro";

/**
 * Stable `code`s of Arnold's channel's `{ ok: false, code, error }` refusals:
 * `proRequired` (403) shows the paywall; `proCheckUnavailable` (503) means
 * the subscription couldn't be checked, so retry instead.
 */
export const arnoldErrorCodes = {
  proCheckUnavailable: "arnold_pro_check_unavailable",
  proRequired: "arnold_pro_required",
} as const;
