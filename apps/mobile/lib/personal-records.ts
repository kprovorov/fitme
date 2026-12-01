import { formatCount, formatUnit, spokenUnit } from "@fitme/i18n";
import type { Translator } from "@fitme/i18n";

import type {
  WorkoutSession,
  WorkoutSessionHistory,
} from "~/hooks/queries/workout-sessions";

/** A Personal record, as a Workout Session and its summary answer it. */
export type PersonalRecord = WorkoutSession["personal_records"][number];

type WeightUnit = WorkoutSessionHistory["weightUnit"];

/** A result: its weight in a unit the caller knows (0 for bodyweight). */
export interface RecordResult {
  reps: number;
  weight: number;
}

/**
 * A result as Fitme writes it (`80 kg × 6`, `Bodyweight × 12`), or, with
 * `spoken`, with its unit spelled out for VoiceOver (`80 kilograms × 6`).
 * The Workout Summary's records and Arnold's Exercise history card write
 * results the same way.
 */
export const recordResultText = (
  i18n: Translator,
  result: RecordResult,
  unit: WeightUnit,
  spoken = false
): string =>
  result.weight === 0
    ? i18n.t("arnold.cards.exerciseHistory.bodyweightResult", {
        reps: result.reps,
      })
    : i18n.t("arnold.cards.exerciseHistory.result", {
        reps: result.reps,
        weight: spoken
          ? spokenUnit(i18n, result.weight, unit)
          : formatUnit(i18n, result.weight, unit),
      });

/**
 * How VoiceOver reads one Personal record ("Bench Press, 100 kilograms × 5
 * reps", "Pull-up, bodyweight × 12 reps"), as History reads it.
 */
export const spokenPersonalRecord = ({
  exerciseName,
  i18n,
  record,
  weightUnit,
}: {
  /** The Exercise's shown name. */
  exerciseName: string;
  i18n: Translator;
  record: RecordResult;
  weightUnit: WeightUnit;
}): string => {
  const result = {
    exercise: exerciseName,
    reps: formatCount(i18n, "reps", record.reps),
  };

  return record.weight === 0
    ? i18n.t("history.bodyweightRecordResult", result)
    : i18n.t("history.recordResult", {
        ...result,
        weight: spokenUnit(i18n, record.weight, weightUnit),
      });
};

/**
 * How VoiceOver reads a set of Personal records after the rest of a row
 * ("Personal record: Bench Press, 100 kilograms × 5 reps"): History's row and
 * the Workout Summary's Exercise rows say it the same way.
 */
export const spokenPersonalRecords = ({
  exerciseName,
  i18n,
  records,
  weightUnit,
}: {
  /** The Exercise's shown name, by its slug. */
  exerciseName: (slug: string) => string;
  i18n: Translator;
  records: readonly PersonalRecord[];
  weightUnit: WeightUnit;
}): string =>
  i18n.t("history.personalRecords", {
    count: records.length,
    records: records
      .map((record) =>
        spokenPersonalRecord({
          exerciseName: exerciseName(record.exercise_slug),
          i18n,
          record,
          weightUnit,
        })
      )
      .join("; "),
  });

/**
 * A Workout Session's Personal records in the order of its Exercises (the
 * first Exercise with each record's slug), any other after them by slug. An
 * answer without the field (an API from before it) counts as none.
 */
export const sessionPersonalRecords = (session: {
  exercises: readonly { exercise_slug: string; order: number }[];
  personal_records?: readonly PersonalRecord[];
}): PersonalRecord[] => {
  const position = new Map<string, number>();

  for (const { exercise_slug, order } of session.exercises) {
    const known = position.get(exercise_slug);

    if (known === undefined || order < known) {
      position.set(exercise_slug, order);
    }
  }

  const at = (slug: string) => position.get(slug) ?? Number.POSITIVE_INFINITY;

  return (session.personal_records ?? []).toSorted(
    (a, b) =>
      at(a.exercise_slug) - at(b.exercise_slug) ||
      a.exercise_slug.localeCompare(b.exercise_slug)
  );
};
