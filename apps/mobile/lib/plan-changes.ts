import type { components } from "@fitme/api-client";
import { formatCount, formatNumber, spokenUnit, unitName } from "@fitme/i18n";
import type { Translator } from "@fitme/i18n";

/**
 * The Public API's Plan Update (`GET /v1/workout-sessions/{id}/plan-update`)
 * as it answers it. Its contract still carries `add_sets` changes and
 * `set_removals`, which it never answers: read it through `exerciseChangesOf`.
 * The app reads its Routine under `routine` only: the old `workout` is left
 * out of the type, since the contract of ADR 0029 drops it.
 */
export type PlanUpdateAnswer = Omit<
  components["schemas"]["PlanUpdate"],
  "workout"
>;

/**
 * One Exercise change: an Exercise replaced, added or removed. Sets added to
 * or removed from an Exercise that stays are never part of a Plan Update.
 */
export type PlanUpdateChange = Exclude<
  components["schemas"]["PlanUpdateChange"],
  { kind: "add_sets" }
>;

export type ExerciseChangeKind = PlanUpdateChange["kind"];

/**
 * The Plan Update the app asks about: the Plan and Routine a finished Workout
 * Session would update (null when they're gone), its Exercise changes in
 * Routine order (Exercises as slugs), and the unit of their weights.
 */
export interface PlanUpdate {
  changes: PlanUpdateChange[];
  plan: PlanUpdateAnswer["plan"];
  routine: PlanUpdateAnswer["routine"];
  weight_unit: PlanUpdateAnswer["weight_unit"];
}

const isExerciseChange = (
  change: components["schemas"]["PlanUpdateChange"]
): change is PlanUpdateChange => change.kind !== "add_sets";

/**
 * The one place an answer becomes the Plan Update the app asks about: its
 * Exercise changes alone. An `add_sets` change or a `set_removals` entry (an
 * API rolled back) is dropped, so it's never shown and never asks on its own.
 * Accepting an Exercise change on such an API would still save its added
 * sets: the project accepts that as rare and harmless.
 */
export const exerciseChangesOf = ({
  changes,
  plan,
  routine,
  weight_unit,
}: PlanUpdateAnswer): PlanUpdate => ({
  changes: changes.filter(isExerciseChange),
  plan,
  routine,
  weight_unit,
});

type PlanUpdateSet = components["schemas"]["PlanUpdateSet"];

type WeightUnit = PlanUpdate["weight_unit"];

export interface PlanChangeLine {
  /** The line spelled out for VoiceOver, without `×` and `·`. */
  accessibilityLabel: string;
  text: string;
}

// A set with no weight is bodyweight: its reps alone, as the sets table's
// target column shows it.
const isBodyweight = ({ weight }: PlanUpdateSet) => !(weight > 0);

// The unit follows the last weighted set: a no-break space before it, so a
// line that wraps never leaves the unit alone on the next one. A line of
// bodyweight sets has no unit at all.
const setsText = (
  translator: Translator,
  sets: PlanUpdateSet[],
  unit: WeightUnit
) => {
  const lastWeighted = sets.findLastIndex((set) => !isBodyweight(set));

  return sets
    .map((set, index) => {
      const reps = formatNumber(translator, set.reps);

      if (isBodyweight(set)) {
        return reps;
      }

      const text = `${reps}×${formatNumber(translator, set.weight)}`;

      return index === lastWeighted
        ? `${text}\u00A0${unitName(translator, unit)}`
        : text;
    })
    .join(", ");
};

const spokenSets = (
  translator: Translator,
  sets: PlanUpdateSet[],
  unit: WeightUnit
) =>
  sets
    .map((set) => {
      const reps = formatCount(translator, "reps", set.reps);

      return isBodyweight(set)
        ? reps
        : translator.t("planUpdate.changes.spokenSet", {
            reps,
            weight: spokenUnit(translator, set.weight, unit),
          });
    })
    .join(", ");

/** Whether the Plan Update has something to ask the User about. */
export const hasPlanUpdate = (planUpdate: PlanUpdate): boolean =>
  planUpdate.changes.length > 0;

/** Every Exercise slug the Plan Update names, for the Library. */
export const planUpdateSlugs = (planUpdate: PlanUpdate): string[] =>
  planUpdate.changes.flatMap((change) =>
    change.kind === "replace_exercise"
      ? [change.replaced_exercise_slug, change.exercise_slug]
      : [change.exercise_slug]
  );

/** A line naming the sets after its title: "Add Cable Fly · 12×15 kg". */
const lineWithSets = (
  title: string,
  sets: PlanUpdateSet[],
  weightUnit: WeightUnit,
  translator: Translator
): PlanChangeLine => ({
  accessibilityLabel: translator.t("planUpdate.changes.spokenLine", {
    change: title,
    sets: spokenSets(translator, sets, weightUnit),
  }),
  text: translator.t("planUpdate.changes.line", {
    change: title,
    sets: setsText(translator, sets, weightUnit),
  }),
});

/**
 * The sheet's line for one change, weights in `weightUnit` and each Exercise
 * by `nameOf` its slug, its text, numbers, units and counts from
 * `translator`'s catalog: "Replace Bench Press with Dumbbell Press · 8×30,
 * 6×30 kg", "Add Cable Fly · 12×15 kg" ("Додати «Cable Fly» · 12×15 кг"),
 * "Remove Dips", a bodyweight set as its reps alone ("Add Dips · 10×20 kg,
 * 10").
 */
export const formatPlanChange = (
  change: PlanUpdateChange,
  weightUnit: WeightUnit,
  nameOf: (slug: string) => string,
  translator: Translator
): PlanChangeLine => {
  const exercise = nameOf(change.exercise_slug);
  let title: string;

  switch (change.kind) {
    case "replace_exercise": {
      title = translator.t("planUpdate.changes.replace", {
        exercise,
        replaced: nameOf(change.replaced_exercise_slug),
      });
      break;
    }

    case "add_exercise": {
      title = translator.t("planUpdate.changes.add", { exercise });
      break;
    }

    case "remove_exercise": {
      const text = translator.t("planUpdate.changes.remove", { exercise });

      return { accessibilityLabel: text, text };
    }

    default: {
      const unknown: never = change;
      throw new Error(`Unknown plan change ${JSON.stringify(unknown)}`);
    }
  }

  return lineWithSets(title, change.sets, weightUnit, translator);
};

/** How many Exercise changes of each kind, for analytics. */
export const countPlanChanges = (
  planUpdate: PlanUpdate
): Record<ExerciseChangeKind, number> => {
  const counts: Record<ExerciseChangeKind, number> = {
    add_exercise: 0,
    remove_exercise: 0,
    replace_exercise: 0,
  };

  for (const { kind } of planUpdate.changes) {
    counts[kind] += 1;
  }

  return counts;
};

/** What every Plan Update analytics event says about the question. */
export const planUpdateProperties = (
  sessionId: string,
  { plan, routine }: PlanUpdate
) => ({
  plan_id: plan?.id,
  workout_id: routine?.id,
  workout_session_id: sessionId,
});
