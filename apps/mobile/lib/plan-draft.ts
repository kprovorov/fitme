import type { components } from "@fitme/api-client";
import {
  experienceLevels,
  goals,
  MAX_EXERCISES_PER_ROUTINE,
  MAX_FREQUENCY,
  MAX_PLAN_NAME_LENGTH,
  MAX_PLAN_TEXT_LENGTH,
  MAX_REPS,
  MAX_REST_SECONDS,
  MAX_SETS_PER_EXERCISE,
  MAX_WEIGHT,
  MAX_WEIGHT_DECIMALS,
  MAX_WORKOUT_DURATION_MINUTES,
  MAX_ROUTINES_PER_PLAN,
  MIN_FREQUENCY,
  places,
} from "@fitme/core";
import type { ExperienceLevel, Goal, Place } from "@fitme/core";

import type { FullPlan, PlanRoutine } from "~/hooks/queries/plans";
import type { NewPlan } from "~/lib/plan-card";

/**
 * One planned set of the draft, with the id it was loaded under.
 *
 * Each target is `null` while its field holds something the write can't take
 * (empty, not a number, out of bounds), so Save can be disabled for it;
 * `isSavablePlanDraft` is what decides.
 */
/** One target of a set: what its field writes into the draft. */
export type DraftSetTarget = "reps" | "rest" | "weight";

/**
 * Each target's bounds, as `PUT /v1/plans/{id}` takes them: what a field
 * holds the User to, and what it names when they break it.
 */
export const SET_TARGET_BOUNDS = {
  reps: { max: MAX_REPS, min: 1 },
  rest: { max: MAX_REST_SECONDS, min: 0 },
  weight: { decimals: MAX_WEIGHT_DECIMALS, max: MAX_WEIGHT, min: 0 },
} as const;

export interface DraftSet {
  id?: string;
  /**
   * Its identity in the draft, for its React key: the id it was loaded
   * under, or a fresh one for a new set. Never sent.
   */
  key: string;
  reps: number | null;
  rest: number | null;
  weight: number | null;
}

/** One Exercise of a draft Routine, by its Exercise slug. */
export interface DraftExercise {
  exerciseSlug: string;
  id?: string;
  /**
   * Its identity in the draft: its React key, and what the picker replaces.
   * The id it was loaded under, or a fresh one for a new Exercise.
   */
  key: string;
  sets: DraftSet[];
}

/** One Routine of the draft, in rotation order. */
export interface DraftRoutine {
  /** Never shown: the editor sends it back as it was loaded. */
  description: string;
  exercises: DraftExercise[];
  id?: string;
  /**
   * Its identity in the draft: its React key, and the Routine editor's route
   * param. The id it was loaded under, or a fresh one for a new Routine.
   */
  key: string;
  name: string;
}

/**
 * The Plan the editor is working on: the Plan in full as it was loaded, ids
 * included, with every field the editor can change. It's held in memory for
 * one editor opening and never persisted (`hooks/plan-draft.ts`).
 *
 * A row's `id` is the one the Plan was read under, which the whole-Plan save
 * keeps (ADR 0016); a row without one is new. Its `key` is the draft's own
 * identity for it, which a new row has too, so a React key and a route
 * param survive a reorder. The four details are nullable, because a Plan may
 * leave them unset (ADR 0017), and the note is carried through unseen.
 *
 * `frequency` and `workoutDuration` hold what the User typed, out of bounds
 * included, so the editor can say what's wrong; `isSavablePlanDraft` is what
 * decides whether it can be saved.
 */
export interface PlanDraft {
  description: string;
  experienceLevel: ExperienceLevel | null;
  frequency: number | null;
  goal: Goal | null;
  name: string;
  note: string | null;
  place: Place | null;
  /**
   * The unit every weight in the draft is in, taken with them from the read.
   * It is never edited: it's held so the set rows label the numbers they
   * actually show, and so the editor can tell that the User's unit changed
   * underneath it (`planUnitsChanged`).
   */
  weightUnit: FullPlan["weight_unit"];
  workoutDuration: number | null;
  routines: DraftRoutine[];
}

/** A change to the draft, as the editor's store takes it. */
export type DraftChange = (change: (draft: PlanDraft) => PlanDraft) => void;

/** A set every target of which the whole-Plan save can take. */
export type SavableDraftSet = DraftSet & {
  reps: number;
  rest: number;
  weight: number;
};

/**
 * An Exercise with at least one savable set, as the write requires. The
 * narrowed list replaces the draft's rather than intersecting it: `.map`
 * over an intersection of two array types reads the first one's element.
 */
export type SavableDraftExercise = Omit<DraftExercise, "sets"> & {
  sets: SavableDraftSet[];
};

/** A Routine with at least one savable Exercise, as the write requires. */
export type SavableDraftRoutine = Omit<DraftRoutine, "exercises"> & {
  exercises: SavableDraftExercise[];
};

/**
 * A draft every required field of which is in bounds: what `savePlanBody`
 * and `createPlanBody` take, so a body never goes out with a detail or a
 * target the write can't express. Only the name and the frequency are
 * required: the four details stay nullable, since a Plan may leave each
 * unset (ADR 0017).
 */
export type SavablePlanDraft = Omit<PlanDraft, "routines"> & {
  frequency: number;
  routines: SavableDraftRoutine[];
};

/** A Routine of `SavedPlanBody`, with the id it was read under unless it's new. */
type SavedRoutineBody = components["schemas"]["SavedPlanRoutine"];

/**
 * `PUT /v1/plans/{id}`'s body: the whole Plan, each row with its id. Its
 * Routines go under `routines`, never their old name `workouts`, which the
 * API drops at the contract of ADR 0029.
 */
export type SavedPlanBody = Omit<
  components["schemas"]["SavedPlan"],
  "routines" | "workouts"
> & { routines: SavedRoutineBody[] };

/**
 * `POST /v1/plans`'s body, bar `activate`: a Plan the builder is creating,
 * so no row carries an id yet. Its Routines go under `routines`, as the
 * save's do.
 */
export type NewPlanBody = NewPlan;

/**
 * The `planId` the Plan editor is opened under while it is creating a Plan
 * rather than editing one: no Plan exists yet, so there is nothing to read
 * and Save goes through `POST /v1/plans`. A real Plan id is a uuid, so it is
 * never this.
 */
export const NEW_PLAN_ID = "new";

/**
 * The `step` route param that opens Create Plan (`/plans/create`) straight at
 * its naming step, the create sheet, skipping the choice: for an entry that
 * has already offered "Build it yourself" itself.
 */
export const CREATE_PLAN_NAMING_STEP = "naming";

/** What a new Exercise's sets start at: 3 × 10 reps, bodyweight, 90 s rest. */
export const NEW_EXERCISE_SET_COUNT = 3;
const NEW_SET = { reps: 10, rest: 90, weight: 0 } as const;

const DIGITS = /^\d+$/u;

/**
 * What the editor's and the create sheet's number fields write into a draft:
 * the whole number `text` holds, `null` when the field is empty — which an
 * optional field reads as unset (ADR 0017) — and `Number.NaN` for anything
 * else, so a field holding `45.5` is never mistaken for a cleared one.
 * `isPlanNumberIn` is what every reader holds the value to.
 */
export const wholePlanNumber = (text: string): number | null => {
  const trimmed = text.trim();

  if (trimmed === "") {
    return null;
  }

  if (!DIGITS.test(trimmed)) {
    return Number.NaN;
  }

  const value = Number(trimmed);

  return Number.isSafeInteger(value) ? value : Number.NaN;
};

let keys = 0;

/**
 * A fresh identity for a row the draft is adding. A loaded row takes its own
 * id instead, so building a draft from the same Plan twice gives the same
 * keys and `planDraftChanged` compares the two by value.
 */
const newDraftKey = (): string => {
  keys += 1;

  return `new-${keys}`;
};

/** One of `choices`, or `null` for a value the Plan doesn't have. */
const choice = <TChoice extends string>(
  choices: readonly TChoice[],
  value: string | null
): TChoice | null => choices.find((candidate) => candidate === value) ?? null;

const draftRoutine = (routine: PlanRoutine): DraftRoutine => ({
  description: routine.description,
  exercises: routine.exercises.map((exercise) => ({
    exerciseSlug: exercise.exercise_slug,
    id: exercise.id,
    key: exercise.id,
    sets: exercise.sets.map((set) => ({
      id: set.id,
      key: set.id,
      reps: set.reps_recommended,
      rest: set.rest_recommended,
      weight: set.weight_recommended,
    })),
  })),
  id: routine.id,
  key: routine.id,
  name: routine.name,
});

/**
 * The draft an edit starts from: the Plan in full as it was read, with its
 * Routines in rotation order (the API answers them in it). A detail the API
 * doesn't know (or hasn't got) is unset rather than guessed.
 */
export const planDraftFrom = (plan: FullPlan): PlanDraft => ({
  description: plan.description ?? "",
  experienceLevel: choice(experienceLevels, plan.experience_level),
  frequency: plan.frequency,
  goal: choice(goals, plan.goal),
  name: plan.name ?? "",
  note: plan.note,
  place: choice(places, plan.place),
  weightUnit: plan.weight_unit,
  workoutDuration: plan.workout_duration,
  routines: plan.routines.map(draftRoutine),
});

/**
 * Whether the Plan now reads in another unit than the draft's weights are
 * in: the User's measurement system was switched somewhere else (another
 * device, Arnold, MCP) while the editor was open, and the API converted
 * every stored weight. The draft keeps what the User typed, so saving it
 * now would write those numbers as the new unit — 60 kg as 60 lbs. The
 * editor refuses to save until the draft is reopened on the new unit.
 */
export const planUnitsChanged = (draft: PlanDraft, plan: FullPlan) =>
  draft.weightUnit !== plan.weight_unit;

/**
 * Whether the value a number field wrote is a whole number within those
 * bounds: `null` (an empty field) and `Number.NaN` (text that isn't a whole
 * number) are both outside. Every reader of such a field goes through it.
 */
export const isPlanNumberIn = (
  value: number | null,
  min: number,
  max: number
): value is number =>
  value !== null && Number.isInteger(value) && value >= min && value <= max;

/** Within 0.01 of a whole cent: a weight the write's numeric(8,2) can hold. */
const isStorableWeight = (value: number | null): value is number =>
  value !== null &&
  value >= 0 &&
  value <= MAX_WEIGHT &&
  Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;

const isSavableName = (name: string) => {
  const trimmed = name.trim();

  return trimmed.length >= 1 && trimmed.length <= MAX_PLAN_NAME_LENGTH;
};

/**
 * Whether one target is one the write can take: what marks its field and,
 * when it can't, what disables Save. A value loaded out of bounds (a reps
 * target of 0, which the Plan Update can write) fails it like a typed one,
 * so the row always says why Save is off.
 */
export const isSavableTarget = (
  target: DraftSetTarget,
  value: number | null
): value is number => {
  if (target === "weight") {
    return isStorableWeight(value);
  }

  const { max, min } = SET_TARGET_BOUNDS[target];

  return isPlanNumberIn(value, min, max);
};

/** Whether a set's three targets are all in the write's bounds. */
export const isSavableSet = (set: DraftSet): set is SavableDraftSet =>
  isSavableTarget("reps", set.reps) &&
  isSavableTarget("rest", set.rest) &&
  isSavableTarget("weight", set.weight);

/** Whether an Exercise has at least one set and every set is savable. */
const isSavableExercise = (
  exercise: DraftExercise
): exercise is SavableDraftExercise =>
  exercise.sets.length >= 1 && exercise.sets.every(isSavableSet);

/**
 * Whether a Routine can be saved: a name, at least one Exercise, and every
 * Exercise with savable sets. It's what the Plan editor's row says is wrong.
 */
export const isSavableRoutine = (
  routine: DraftRoutine
): routine is SavableDraftRoutine =>
  isSavableName(routine.name) &&
  routine.exercises.length >= 1 &&
  routine.exercises.every(isSavableExercise);

/**
 * Whether the draft can be saved: a name and a frequency within
 * `@fitme/core`'s bounds, at least one Routine, and every Routine savable (a
 * name, an Exercise, and every set's targets in bounds). The goal, place,
 * experience level and Workout duration are optional (ADR 0017): each may be
 * unset, and a duration that is set must be within its own bounds. It's what
 * Save is enabled by.
 */
export const isSavablePlanDraft = (
  draft: PlanDraft
): draft is SavablePlanDraft =>
  isSavableName(draft.name) &&
  draft.description.length <= MAX_PLAN_TEXT_LENGTH &&
  isPlanNumberIn(draft.frequency, MIN_FREQUENCY, MAX_FREQUENCY) &&
  (draft.workoutDuration === null ||
    isPlanNumberIn(draft.workoutDuration, 1, MAX_WORKOUT_DURATION_MINUTES)) &&
  draft.routines.length >= 1 &&
  draft.routines.every(isSavableRoutine);

/** A text field the write leaves out when there's nothing in it. */
const textOrNothing = (value: string) => {
  const trimmed = value.trim();

  return trimmed === "" ? {} : { description: trimmed };
};

/**
 * The four optional details as both Plan writes take them, each one optional
 * (ADR 0017).
 */
type PlanDetailsBody = Pick<
  SavedPlanBody,
  "experience_level" | "goal" | "place" | "workout_duration"
>;

/**
 * The four optional details, each left out when the Plan hasn't got it
 * (ADR 0017): a create then stores it unset, and a save clears it. Only the
 * ones the User set go out.
 */
const planDetails = (draft: SavablePlanDraft): PlanDetailsBody => {
  const details: PlanDetailsBody = {};

  if (draft.experienceLevel !== null) {
    details.experience_level = draft.experienceLevel;
  }

  if (draft.goal !== null) {
    details.goal = draft.goal;
  }

  if (draft.place !== null) {
    details.place = draft.place;
  }

  if (draft.workoutDuration !== null) {
    details.workout_duration = draft.workoutDuration;
  }

  return details;
};

/**
 * The body `POST /v1/plans` takes for a Plan built by hand: no row has an id
 * yet, and only the details the User set go out, so the Plan stores the rest
 * unset (ADR 0017). The Plan's own description and every Routine's are
 * required by the create's schema, so an empty one goes out as `""`.
 */
export const createPlanBody = (draft: SavablePlanDraft): NewPlanBody => ({
  ...planDetails(draft),
  description: draft.description.trim(),
  frequency: draft.frequency,
  name: draft.name.trim(),
  routines: draft.routines.map((routine) => ({
    description: routine.description,
    exercises: routine.exercises.map((exercise) => ({
      exercise_slug: exercise.exerciseSlug,
      sets: exercise.sets.map((set) => ({
        reps_recommended: set.reps,
        rest_recommended: set.rest,
        weight_recommended: set.weight,
      })),
    })),
    name: routine.name.trim(),
  })),
});

/**
 * The body `PUT /v1/plans/{id}` takes, field by field: the write's schema is
 * strict, so nothing the read carries along (`order`, `cover`, `plan_id`,
 * the timestamps) and nothing the draft holds for itself (`key`) may go
 * back. Every row sent with its id keeps it, and an empty description — or a
 * detail the User cleared — is left out, which clears it.
 */
export const savePlanBody = (draft: SavablePlanDraft): SavedPlanBody => ({
  ...planDetails(draft),
  ...textOrNothing(draft.description),
  frequency: draft.frequency,
  name: draft.name.trim(),
  note: draft.note,
  routines: draft.routines.map((routine) => {
    const savedRoutine: SavedRoutineBody = {
      ...textOrNothing(routine.description),
      exercises: routine.exercises.map((exercise) => {
        const savedExercise: SavedRoutineBody["exercises"][number] = {
          exercise_slug: exercise.exerciseSlug,
          sets: exercise.sets.map((set) => {
            const savedSet: SavedRoutineBody["exercises"][number]["sets"][number] =
              {
                reps_recommended: set.reps,
                rest_recommended: set.rest,
                weight_recommended: set.weight,
              };

            if (set.id !== undefined) {
              savedSet.id = set.id;
            }

            return savedSet;
          }),
        };

        if (exercise.id !== undefined) {
          savedExercise.id = exercise.id;
        }

        return savedExercise;
      }),
      name: routine.name.trim(),
    };

    if (routine.id !== undefined) {
      savedRoutine.id = routine.id;
    }

    return savedRoutine;
  }),
});

/**
 * The id the save gave each row it created, by the key that row was sent
 * under. The answer carries the Plan exactly as the body sent it — Routines
 * in rotation order, each one's Exercises and sets in theirs — so the two
 * are walked in lockstep; a list the answer doesn't match is left alone
 * rather than guessed at.
 */
const savedIdsByKey = (
  sent: PlanDraft,
  saved: FullPlan
): Map<string, string> => {
  const ids = new Map<string, string>();

  if (saved.routines.length !== sent.routines.length) {
    return ids;
  }

  for (const [at, routine] of sent.routines.entries()) {
    const savedRoutine = saved.routines[at];
    ids.set(routine.key, savedRoutine.id);

    if (savedRoutine.exercises.length !== routine.exercises.length) {
      continue;
    }

    for (const [index, exercise] of routine.exercises.entries()) {
      const savedExercise = savedRoutine.exercises[index];
      ids.set(exercise.key, savedExercise.id);

      if (savedExercise.sets.length !== exercise.sets.length) {
        continue;
      }

      for (const [position, set] of exercise.sets.entries()) {
        ids.set(set.key, savedExercise.sets[position].id);
      }
    }
  }

  return ids;
};

/** That row with the id the save gave it, or as it is when it had one. */
const withSavedId = <TRow extends { id?: string; key: string }>(
  row: TRow,
  ids: Map<string, string>
): TRow => {
  const id = row.id ?? ids.get(row.key);

  return id === row.id ? row : { ...row, id };
};

/**
 * The draft with the ids the save gave the rows it created, so the next Save
 * updates those rows in place instead of sending them with no id again —
 * which the whole-Plan save reads as "deleted, and a new one added",
 * replacing a Routine's Cover and cutting its Workout Sessions loose.
 *
 * It matches by the draft's own `key`, not by position, so edits made while
 * the save was in flight (a reorder, a removal, another new row) keep what
 * they are: a row the draft no longer has is dropped, and one added since
 * stays new.
 */
export const adoptSavedIds = (
  draft: PlanDraft,
  sent: PlanDraft,
  saved: FullPlan
): PlanDraft => {
  const ids = savedIdsByKey(sent, saved);

  if (ids.size === 0) {
    return draft;
  }

  return {
    ...draft,
    routines: draft.routines.map((routine) => ({
      ...withSavedId(routine, ids),
      exercises: routine.exercises.map((exercise) => ({
        ...withSavedId(exercise, ids),
        sets: exercise.sets.map((set) => withSavedId(set, ids)),
      })),
    })),
  };
};

/** The draft with the Routine at `index` moved by `by` (-1 up, 1 down). */
export const moveDraftRoutine = (
  draft: PlanDraft,
  index: number,
  by: -1 | 1
): PlanDraft => {
  const to = index + by;

  if (to < 0 || to >= draft.routines.length) {
    return draft;
  }

  const routines = [...draft.routines];
  const [moved] = routines.splice(index, 1);
  routines.splice(to, 0, moved);

  return { ...draft, routines };
};

/** The draft without the Routine at `index`. */
export const removeDraftRoutine = (
  draft: PlanDraft,
  index: number
): PlanDraft => ({
  ...draft,
  routines: draft.routines.filter((_routine, at) => at !== index),
});

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * What a Routine added now is called: the letter of its place in the
 * rotation (the fourth takes "D"), moved on to the next letter while a
 * Routine of the draft already goes by that name, so no two read the same.
 * `nameFor` is the catalog's name for a letter, so this reads in the App
 * language.
 */
export const nextRoutineName = (
  routines: readonly DraftRoutine[],
  nameFor: (letter: string) => string
): string => {
  const taken = new Set(routines.map((routine) => routine.name.trim()));
  const from = routines.length % LETTERS.length;

  const letters = Array.from(
    { length: LETTERS.length },
    (_letter, at) => LETTERS[(from + at) % LETTERS.length]
  );

  const free = letters.find((letter) => !taken.has(nameFor(letter)));

  return nameFor(free ?? LETTERS[from]);
};

/** Whether another Routine fits the Plan (`@fitme/core`'s cap). */
export const canAddDraftRoutine = (draft: PlanDraft) =>
  draft.routines.length < MAX_ROUTINES_PER_PLAN;

/**
 * The draft with a new, empty Routine named `name` at the end of the
 * rotation, and its key, so the caller can open it. The Plan's cap is the
 * caller's to check (`canAddDraftRoutine` disables Add).
 */
export const addDraftRoutine = (draft: PlanDraft, name: string) => {
  const routine: DraftRoutine = {
    description: "",
    exercises: [],
    key: newDraftKey(),
    name,
  };

  return {
    draft: { ...draft, routines: [...draft.routines, routine] },
    key: routine.key,
  };
};

/**
 * The draft a create starts from (the create sheet's name and frequency):
 * one empty Routine per weekly session, named by letter, and no detail set —
 * the goal, place, experience level and Workout duration are the User's to
 * fill in or leave unset (ADR 0017). `weightUnit` is the User's own, so the
 * set rows label the targets they type.
 */
export const newPlanDraft = ({
  frequency,
  name,
  nameFor,
  weightUnit,
}: {
  /** `null` when the create sheet gave none, which Save then refuses. */
  frequency: number | null;
  name: string;
  /** The catalog's name for a letter, so the Routines read in the App language. */
  nameFor: (letter: string) => string;
  weightUnit: PlanDraft["weightUnit"];
}): PlanDraft => {
  let draft: PlanDraft = {
    description: "",
    experienceLevel: null,
    frequency,
    goal: null,
    name,
    note: null,
    place: null,
    weightUnit,
    workoutDuration: null,
    routines: [],
  };

  const count = isPlanNumberIn(frequency, 0, Number.MAX_SAFE_INTEGER)
    ? Math.min(frequency, MAX_ROUTINES_PER_PLAN)
    : 0;

  for (let at = 0; at < count; at += 1) {
    ({ draft } = addDraftRoutine(
      draft,
      nextRoutineName(draft.routines, nameFor)
    ));
  }

  return draft;
};

/** The Routine of the draft with that key, or `undefined` once it's gone. */
export const draftRoutineByKey = (
  draft: PlanDraft,
  key: string
): DraftRoutine | undefined =>
  draft.routines.find((routine) => routine.key === key);

/** The draft with `change` applied to the Routine with that key. */
const changeRoutine = (
  draft: PlanDraft,
  key: string,
  change: (routine: DraftRoutine) => DraftRoutine
): PlanDraft => ({
  ...draft,
  routines: draft.routines.map((routine) =>
    routine.key === key ? change(routine) : routine
  ),
});

/** The draft with the Routine renamed. */
export const renameDraftRoutine = (
  draft: PlanDraft,
  key: string,
  name: string
): PlanDraft => changeRoutine(draft, key, (routine) => ({ ...routine, name }));

/** Whether another Exercise fits the Routine (`@fitme/core`'s cap). */
export const canAddDraftExercise = (routine: DraftRoutine) =>
  routine.exercises.length < MAX_EXERCISES_PER_ROUTINE;

const newSet = (): DraftSet => ({ ...NEW_SET, key: newDraftKey() });

/**
 * The draft with the Exercise appended to the Routine, at
 * `NEW_EXERCISE_SET_COUNT` sets of 10 reps, no weight and 90 s rest, so only
 * what the User wants different is theirs to change.
 */
export const addDraftExercise = (
  draft: PlanDraft,
  routineKey: string,
  exerciseSlug: string
): PlanDraft =>
  changeRoutine(draft, routineKey, (routine) => ({
    ...routine,
    exercises: [
      ...routine.exercises,
      {
        exerciseSlug,
        key: newDraftKey(),
        sets: Array.from({ length: NEW_EXERCISE_SET_COUNT }, newSet),
      },
    ],
  }));

/**
 * The draft with the Exercise swapped for another in place: the row, its id
 * and its set rows stay, so swapping a movement doesn't mean retyping the
 * sets.
 */
export const replaceDraftExercise = (
  draft: PlanDraft,
  routineKey: string,
  exerciseKey: string,
  exerciseSlug: string
): PlanDraft =>
  changeRoutine(draft, routineKey, (routine) => ({
    ...routine,
    exercises: routine.exercises.map((exercise) =>
      exercise.key === exerciseKey ? { ...exercise, exerciseSlug } : exercise
    ),
  }));

/** The draft without that Exercise, its sets with it. */
export const removeDraftExercise = (
  draft: PlanDraft,
  routineKey: string,
  exerciseKey: string
): PlanDraft =>
  changeRoutine(draft, routineKey, (routine) => ({
    ...routine,
    exercises: routine.exercises.filter(
      (exercise) => exercise.key !== exerciseKey
    ),
  }));

/** The draft with that Exercise moved by `by` (-1 up, 1 down). */
export const moveDraftExercise = (
  draft: PlanDraft,
  routineKey: string,
  exerciseKey: string,
  by: -1 | 1
): PlanDraft =>
  changeRoutine(draft, routineKey, (routine) => {
    const index = routine.exercises.findIndex(
      (exercise) => exercise.key === exerciseKey
    );

    const to = index + by;

    if (index === -1 || to < 0 || to >= routine.exercises.length) {
      return routine;
    }

    const exercises = [...routine.exercises];
    const [moved] = exercises.splice(index, 1);
    exercises.splice(to, 0, moved);

    return { ...routine, exercises };
  });

/** Whether another set fits the Exercise (`@fitme/core`'s cap). */
export const canAddDraftSet = (exercise: DraftExercise) =>
  exercise.sets.length < MAX_SETS_PER_EXERCISE;

/** The draft with `change` applied to that Exercise. */
const changeExercise = (
  draft: PlanDraft,
  routineKey: string,
  exerciseKey: string,
  change: (exercise: DraftExercise) => DraftExercise
): PlanDraft =>
  changeRoutine(draft, routineKey, (routine) => ({
    ...routine,
    exercises: routine.exercises.map((exercise) =>
      exercise.key === exerciseKey ? change(exercise) : exercise
    ),
  }));

/**
 * The draft with a set appended to that Exercise, copying the one before it
 * (its id left behind, so it's a new set), or the defaults when it has none.
 */
export const addDraftSet = (
  draft: PlanDraft,
  routineKey: string,
  exerciseKey: string
): PlanDraft =>
  changeExercise(draft, routineKey, exerciseKey, (exercise) => {
    const previous = exercise.sets.at(-1);

    const added: DraftSet = previous
      ? {
          key: newDraftKey(),
          reps: previous.reps,
          rest: previous.rest,
          weight: previous.weight,
        }
      : newSet();

    return { ...exercise, sets: [...exercise.sets, added] };
  });

/** The draft without that set. */
export const removeDraftSet = (
  draft: PlanDraft,
  routineKey: string,
  exerciseKey: string,
  setKey: string
): PlanDraft =>
  changeExercise(draft, routineKey, exerciseKey, (exercise) => ({
    ...exercise,
    sets: exercise.sets.filter((set) => set.key !== setKey),
  }));

/** The draft with one of that set's targets changed. */
export const updateDraftSet = (
  draft: PlanDraft,
  routineKey: string,
  exerciseKey: string,
  setKey: string,
  target: DraftSetTarget,
  value: number | null
): PlanDraft =>
  changeExercise(draft, routineKey, exerciseKey, (exercise) => ({
    ...exercise,
    sets: exercise.sets.map((set) =>
      set.key === setKey ? { ...set, [target]: value } : set
    ),
  }));

/**
 * Whether the draft differs from the one the editor opened on: what decides
 * whether leaving asks first. Every draft is built by `planDraftFrom` and
 * changed by spreading it, so the two always have their fields in the same
 * order and comparing them as JSON compares their values.
 */
export const planDraftChanged = (loaded: PlanDraft, draft: PlanDraft) =>
  JSON.stringify(loaded) !== JSON.stringify(draft);
