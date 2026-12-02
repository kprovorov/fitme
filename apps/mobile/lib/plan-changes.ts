import type { components } from "@fitme/api-client";
import { formatCount, formatNumber, spokenUnit, unitName } from "@fitme/i18n";
import type { Translator } from "@fitme/i18n";

/**
 * The Public API's Plan Update (`GET /v1/workout-sessions/{id}/plan-update`):
 * the Plan and Workout a finished Workout Session would update (null when
 * they're gone), its changes and the Plan sets the User removed (each in
 * Workout order, Exercises as slugs), and the unit of their weights.
 */
export type PlanUpdate = components["schemas"]["PlanUpdate"];

export type PlanUpdateChange = components["schemas"]["PlanUpdateChange"];

export type PlanUpdateChangeKind = PlanUpdateChange["kind"];

/**
 * The kinds of change a Plan Update offers: Exercises replaced, added or
 * removed. `add_sets` stays in the API's union but is never answered.
 */
export type ExerciseChangeKind = Exclude<PlanUpdateChangeKind, "add_sets">;

/** The Plan sets of one Exercise that would go, by their targets. */
export type PlanUpdateSetRemoval =
  components["schemas"]["PlanUpdateSetRemoval"];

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

/**
 * The Plan Update's set removals: none in an answer without the field, which
 * an API deployed before it (or rolled back) doesn't send.
 */
export const setRemovalsOf = (
  planUpdate: Pick<Partial<PlanUpdate>, "set_removals">
): PlanUpdateSetRemoval[] => planUpdate.set_removals ?? [];

/** Whether the Plan Update has something to ask the User about. */
export const hasPlanUpdate = (planUpdate: PlanUpdate): boolean =>
  planUpdate.changes.length > 0 || setRemovalsOf(planUpdate).length > 0;

/** Every Exercise slug the Plan Update names, for the Library. */
export const planUpdateSlugs = (planUpdate: PlanUpdate): string[] => [
  ...planUpdate.changes.flatMap((change) =>
    change.kind === "replace_exercise"
      ? [change.replaced_exercise_slug, change.exercise_slug]
      : [change.exercise_slug]
  ),
  ...setRemovalsOf(planUpdate).map(({ exercise_slug }) => exercise_slug),
];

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
 * 6×30 kg", "Add Cable Fly · 12×15 kg", "Remove Dips", "Add 1 set to Squat ·
 * 5×100 kg" ("Додати 2 підходи до «Squat» · 5×62,5, 5×62,5 кг"), a
 * bodyweight set as its reps alone ("Add 2 sets to Dips · 10×20 kg, 10").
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

    case "add_sets": {
      title = translator.t("planUpdate.changes.addSets", {
        count: change.sets.length,
        exercise,
      });
      break;
    }

    default: {
      const unknown: never = change;
      throw new Error(`Unknown plan change ${JSON.stringify(unknown)}`);
    }
  }

  return lineWithSets(title, change.sets, weightUnit, translator);
};

/**
 * The sheet's line for one Exercise's set removal, naming the Plan sets that
 * go by their targets: "Remove 1 set from Squat · 10×40 kg".
 */
export const formatSetRemoval = (
  { exercise_slug, sets }: PlanUpdateSetRemoval,
  weightUnit: WeightUnit,
  nameOf: (slug: string) => string,
  translator: Translator
): PlanChangeLine =>
  lineWithSets(
    translator.t("planUpdate.changes.removeSets", {
      count: sets.length,
      exercise: nameOf(exercise_slug),
    }),
    sets,
    weightUnit,
    translator
  );

/**
 * How many Exercise changes of each kind, for analytics. Sets added to or
 * removed from an Exercise that stays are never counted: the Plan Update
 * doesn't offer them.
 */
export const countPlanChanges = (
  planUpdate: PlanUpdate
): Record<ExerciseChangeKind, number> => {
  const counts: Record<ExerciseChangeKind, number> = {
    add_exercise: 0,
    remove_exercise: 0,
    replace_exercise: 0,
  };

  for (const { kind } of planUpdate.changes) {
    if (kind !== "add_sets") {
      counts[kind] += 1;
    }
  }

  return counts;
};

/** What every Plan Update analytics event says about the question. */
export const planUpdateProperties = (
  sessionId: string,
  { plan, workout }: PlanUpdate
) => ({
  plan_id: plan?.id,
  workout_id: workout?.id,
  workout_session_id: sessionId,
});
