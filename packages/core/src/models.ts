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
 * The Legacy Library's muscle groups (ADR 0022): the Library API, the v1
 * bundle schema and the Legacy Library's index use them until it's deleted.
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
 * The Legacy Library's Equipment (GLOSSARY.md: Equipment; ADR 0022): the gear
 * an Exercise needs, as the Library API, the v1 bundle schema, the SDK, MCP,
 * Arnold, i18n and the app read it today. A new value goes in here first and
 * into the content after. `bodyweight` means an Exercise needs no gear.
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

export const isLegacyEquipment = (value: unknown): value is LegacyEquipment =>
  legacyEquipment.some((item) => item === value);

/**
 * The Library's Muscle groups (GLOSSARY.md: Muscle group; ADR 0022), MoveKit's
 * list. Nothing reads them yet: the Legacy Library's are `legacyMuscleGroups`.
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
 * nothing else is needed. Nothing reads it yet: the Legacy Library's is
 * `legacyEquipment`.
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
  /**
   * Its Routines, in rotation order. Fields keep the stored data's names
   * (`workouts`, `workout_id`) until the tables are renamed (ADR 0029).
   */
  workouts: Routine[];
};

/** One of a Plan's training days (ADR 0029), once called a Workout. */
export type Routine = Model & {
  plan_id: string;
  plan: Plan;
  name: string;
  description: string;
  order: number;
  /** Its Library Cover's id (ADR 0014), `null` until one is assigned. */
  cover: string | null;
  exercises: RoutineExercise[];
};

/** An Exercise in a Routine, with its planned sets. */
export type RoutineExercise = Model & {
  workout_id: string;
  workout: Routine;
  /** The Exercise, by its Exercise slug: details come from the Library API. */
  exercise_slug: string;
  order: number;
  sets: RoutineExerciseSet[];
};

/** A planned set of a Routine Exercise. */
export type RoutineExerciseSet = Model & {
  workout_exercise_id: string;
  order: number;
  reps_recommended: number;
  weight_recommended: number;
  rest_recommended: number;
};

/** Deprecated: the old name of `Routine` (ADR 0029), until every caller has moved. */
export type Workout = Routine;

/** Deprecated: the old name of `RoutineExercise` (ADR 0029), until every caller has moved. */
export type WorkoutExercise = RoutineExercise;

/** Deprecated: the old name of `RoutineExerciseSet` (ADR 0029), until every caller has moved. */
export type WorkoutExerciseSet = RoutineExerciseSet;

export type WorkoutSession = Model & {
  workout_id: string | null;
  plan_id: string | null;
  user_id: string;
  started_at: string;
  /** `null` while the Workout Session is open. */
  finished_at: string | null;
  exercises: WorkoutSessionExercise[];
  /** The Routine it was started from, `null` once that is gone. */
  workout: Routine | null;
};

export type WorkoutSessionExercise = Model & {
  workout_session_id: string;
  /** The Exercise, by its Exercise slug: details come from the Library API. */
  exercise_slug: string;
  order: number;
  sets: WorkoutSessionExerciseSet[];
};

export type WorkoutSessionExerciseSet = Model & {
  workout_session_exercise_id: string;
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
  workouts: RoutineData[];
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

/** Deprecated: the old name of `RoutineData` (ADR 0029), until every caller has moved. */
export type WorkoutData = RoutineData;

/** Deprecated: the old name of `RoutineExerciseData` (ADR 0029), until every caller has moved. */
export type WorkoutExerciseData = RoutineExerciseData;

/** Deprecated: the old name of `RoutineExerciseSetData` (ADR 0029), until every caller has moved. */
export type WorkoutExerciseSetData = RoutineExerciseSetData;

/** Deprecated: the old name of `RoutineExerciseInput` (ADR 0029), until every caller has moved. */
export type WorkoutExerciseInput = RoutineExerciseInput;

/** Deprecated: the old name of `RoutineExerciseSetInput` (ADR 0029), until every caller has moved. */
export type WorkoutExerciseSetInput = RoutineExerciseSetInput;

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
    id: "anthropic/claude-sonnet-5.5",
    label: "Claude Sonnet 5.5",
  },
  {
    id: "google/gemini-4-hydrogen",
    label: "Gemini 4 Hydrogen",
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
