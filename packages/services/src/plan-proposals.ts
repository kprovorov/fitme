import { createHash } from "node:crypto";

import {
  plans,
  weeklyGoalChanges,
  routineExerciseSets as routineExerciseSetsTable,
  routineExercises as routineExercisesTable,
  workoutSessions,
  routines as routinesTable,
} from "@fitme/db";
import type { Transaction } from "@fitme/db";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import { getPlan, savePlan } from "./plans";
import type {
  PlanDetail,
  PlanRoutine,
  PlanSet,
  SavedPlanRoutine,
  SavedPlanSet,
  SavedPlanWithRoutines,
  SavePlanOptions,
} from "./plans";
import { withTwin } from "./routine-names";

/**
 * A Plan's version marker (ADR 0027): a short hash of the Plan in full, its
 * details, the order of its Routines and every Routine, Routine Exercise and
 * set with its id and targets. Two reads of an unchanged Plan give the same
 * marker; any change to one of those gives another: a Plan editor save, a
 * Plan Update, a finished Workout Session's Routine moving to the end of the
 * rotation.
 * Activation and the timestamps don't count, since they change no row of the
 * Plan a proposal is merged into.
 */
export const planVersion = (plan: PlanDetail): string =>
  createHash("sha256")
    .update(
      JSON.stringify([
        plan.id,
        plan.name,
        plan.description,
        plan.note,
        plan.frequency,
        plan.goal,
        plan.place,
        plan.experience_level,
        plan.workout_duration,
        plan.workouts.map((routine) => [
          routine.id,
          routine.order,
          routine.name,
          routine.description,
          routine.cover,
          routine.exercises.map((exercise) => [
            exercise.id,
            exercise.order,
            exercise.exercise_slug,
            exercise.sets.map((set) => [
              set.id,
              set.order,
              set.reps_recommended,
              set.rest_recommended,
              set.weight_recommended,
            ]),
          ]),
        ]),
      ])
    )
    .digest("base64url")
    .slice(0, 22);

/**
 * The Plan details a proposal changes: each one left out stays as it is, and
 * `null` clears an optional one.
 */
export type PlanProposalDetails = Partial<
  Omit<SavedPlanWithRoutines, "routines">
>;

/** A Plan Proposal that changes a Plan, as Arnold read and changed it. */
export interface PlanProposal {
  /** The changed Plan details only. */
  details?: PlanProposalDetails;
  /** The marker of the Plan as Arnold read it (`planVersion`). */
  planVersion: string;
  /** Routines to remove, by id. */
  removedRoutineIds?: string[];
  /** Deprecated: `removedRoutineIds` under its old name (ADR 0029). */
  removedWorkoutIds?: string[];
  /**
   * Changed Routines in full, each with the id it was read under, and new
   * ones without. Every kept Routine Exercise and set keeps its id too; a
   * new one has none.
   */
  routines?: SavedPlanRoutine[];
  /** Deprecated: `routines` under its old name (ADR 0029). */
  workouts?: SavedPlanRoutine[];
}

/**
 * What a saved proposal changed, worked out from the Plan it was merged into.
 * The Routine counts are answered under `routines*` and, until the contract of
 * ADR 0029, under `workouts*` too, the same numbers. The services always
 * answer both, `routines*` as twins no spread or JSON sees
 * (`routine-names.ts`); they're typed optional only so a caller's own values
 * keep compiling until it switches.
 */
export interface PlanProposalChanges {
  exercisesAdded: number;
  exercisesRemoved: number;
  routinesAdded?: number;
  routinesChanged?: number;
  routinesRemoved?: number;
  setsAdded: number;
  setsChanged: number;
  setsRemoved: number;
  /** Deprecated: the same count as `routinesAdded` (ADR 0029). */
  workoutsAdded: number;
  /** Deprecated: the same count as `routinesChanged` (ADR 0029). */
  workoutsChanged: number;
  /** Deprecated: the same count as `routinesRemoved` (ADR 0029). */
  workoutsRemoved: number;
}

/** A proposal's counts as the merge works them out, by the Routine names. */
interface ProposalCounts {
  exercisesAdded: number;
  exercisesRemoved: number;
  routinesAdded: number;
  routinesChanged: number;
  routinesRemoved: number;
  setsAdded: number;
  setsChanged: number;
  setsRemoved: number;
}

/**
 * The counts as a saved proposal answers them: the Routine ones under the old
 * names, with their `routines*` twins (`routine-names.ts`).
 */
const answeredChanges = ({
  routinesAdded,
  routinesChanged,
  routinesRemoved,
  ...counts
}: ProposalCounts): PlanProposalChanges =>
  withTwin(
    withTwin(
      withTwin(
        {
          ...counts,
          workoutsAdded: routinesAdded,
          workoutsChanged: routinesChanged,
          workoutsRemoved: routinesRemoved,
        },
        "routinesAdded",
        routinesAdded
      ),
      "routinesChanged",
      routinesChanged
    ),
    "routinesRemoved",
    routinesRemoved
  );

export type SavePlanProposalResult =
  | { changes: PlanProposalChanges; planId: string; status: "saved" }
  /** The Plan changed since Arnold read it; nothing was written. */
  | { status: "plan_changed" }
  /**
   * An id that isn't one of this Plan's rows, sits under another parent than
   * the one it was sent under, or is sent twice; nothing was written.
   */
  | { ids: string[]; status: "invalid_ids" }
  /** It would leave the Plan with no Routine; nothing was written. */
  | { status: "no_workouts" }
  | { status: "not_found" };

/** `id` as Postgres prints a uuid (lowercase), so it compares with the ones read. */
const lowercaseId = (id: string) => id.toLowerCase();

/** The Routine with every id as Postgres prints it, as `savePlan` reads them. */
const withLowercaseIds = (routine: SavedPlanRoutine): SavedPlanRoutine => ({
  ...routine,
  exercises: routine.exercises.map((exercise) => ({
    ...exercise,
    id: exercise.id === undefined ? undefined : lowercaseId(exercise.id),
    sets: exercise.sets.map((set) => ({
      ...set,
      id: set.id === undefined ? undefined : lowercaseId(set.id),
    })),
  })),
});

/** A Routine as read, as the whole-Plan save takes it back unchanged. */
const savedRoutineOf = (routine: PlanRoutine): SavedPlanRoutine => ({
  description: routine.description,
  exercises: routine.exercises.map((exercise) => ({
    exercise_slug: exercise.exercise_slug,
    id: exercise.id,
    sets: exercise.sets.map((set) => ({
      id: set.id,
      reps_recommended: set.reps_recommended,
      rest_recommended: set.rest_recommended,
      weight_recommended: set.weight_recommended,
    })),
  })),
  id: routine.id,
  name: routine.name,
});

/** A weight as numeric(8,2) stores it, in hundredths. */
const hundredths = (weight: number) => Math.round(weight * 100);

const sameTargets = (read: PlanSet, sent: SavedPlanSet) =>
  read.reps_recommended === sent.reps_recommended &&
  read.rest_recommended === sent.rest_recommended &&
  hundredths(read.weight_recommended) === hundredths(sent.weight_recommended);

const countSets = (routine: SavedPlanRoutine | PlanRoutine) =>
  routine.exercises.reduce((sum, exercise) => sum + exercise.sets.length, 0);

const noChanges = (): ProposalCounts => ({
  exercisesAdded: 0,
  exercisesRemoved: 0,
  routinesAdded: 0,
  routinesChanged: 0,
  routinesRemoved: 0,
  setsAdded: 0,
  setsChanged: 0,
  setsRemoved: 0,
});

/** Every count together: each only grows, so a new total means a change. */
const totalOf = (changes: ProposalCounts): number =>
  Object.values<number>({ ...changes }).reduce(
    (sum: number, count: number) => sum + count,
    0
  );

/**
 * Adds what replacing `read` with `sent` changes to `changes`, and answers
 * whether it changed anything. An Exercise kept under its id but sent with
 * another slug is replaced: one removed and one added.
 */
const countRoutineChange = (
  changes: ProposalCounts,
  read: PlanRoutine,
  sent: SavedPlanRoutine
) => {
  const before = totalOf(changes);
  const readExercises = new Map(read.exercises.map((e) => [e.id, e]));
  const keptExerciseIds = new Set<string>();

  for (const exercise of sent.exercises) {
    const kept =
      exercise.id === undefined ? undefined : readExercises.get(exercise.id);

    if (kept === undefined) {
      changes.exercisesAdded += 1;
      changes.setsAdded += exercise.sets.length;
      continue;
    }

    keptExerciseIds.add(kept.id);

    if (kept.exercise_slug !== exercise.exercise_slug) {
      changes.exercisesAdded += 1;
      changes.exercisesRemoved += 1;
    }

    const readSets = new Map(kept.sets.map((set) => [set.id, set]));
    const keptSetIds = new Set<string>();
    const changedSetIds = new Set<string>();

    for (const set of exercise.sets) {
      const keptSet = set.id === undefined ? undefined : readSets.get(set.id);

      if (keptSet === undefined) {
        changes.setsAdded += 1;
      } else {
        keptSetIds.add(keptSet.id);

        if (!sameTargets(keptSet, set)) {
          changedSetIds.add(keptSet.id);
        }
      }
    }

    changes.setsRemoved += kept.sets.filter(
      (set) => !keptSetIds.has(set.id)
    ).length;

    // A kept set moved to another place in its Exercise changes it too
    const sentOrder = exercise.sets.flatMap((set) =>
      set.id !== undefined && readSets.has(set.id) ? [set.id] : []
    );

    const readOrder = kept.sets.flatMap((set) =>
      keptSetIds.has(set.id) ? [set.id] : []
    );

    for (const [i, id] of sentOrder.entries()) {
      if (readOrder[i] !== id) {
        changedSetIds.add(id);
      }
    }

    changes.setsChanged += changedSetIds.size;
  }

  for (const exercise of read.exercises) {
    if (!keptExerciseIds.has(exercise.id)) {
      changes.exercisesRemoved += 1;
      changes.setsRemoved += exercise.sets.length;
    }
  }

  const keptExerciseOrder = sent.exercises.flatMap((exercise) =>
    exercise.id !== undefined && keptExerciseIds.has(exercise.id)
      ? [exercise.id]
      : []
  );

  const readExerciseOrder = read.exercises.flatMap((exercise) =>
    keptExerciseIds.has(exercise.id) ? [exercise.id] : []
  );

  return (
    totalOf(changes) !== before ||
    keptExerciseOrder.join(",") !== readExerciseOrder.join(",") ||
    read.name !== sent.name ||
    read.description !== (sent.description ?? "")
  );
};

interface Merged {
  changes: ProposalCounts;
  routines: SavedPlanRoutine[];
}

/**
 * The Plan's Routines with the proposal merged in: untouched ones as they are
 * and where they are, changed ones replaced in place, new ones at the end of
 * the rotation, removed ones gone. Answers the ids it can't place (not the
 * Plan's Routines, or sent more than once) instead.
 */
const merge = (
  planRoutines: PlanRoutine[],
  sentRoutines: SavedPlanRoutine[],
  removedIds: string[]
): Merged | { invalid: string[] } => {
  const readRoutines = new Map(planRoutines.map((r) => [r.id, r]));
  const changed = new Map<string, SavedPlanRoutine>();
  const removed = new Set<string>();
  const invalid = new Set<string>();
  const added: SavedPlanRoutine[] = [];

  for (const routine of sentRoutines) {
    if (routine.id === undefined) {
      added.push(routine);
      continue;
    }

    const id = lowercaseId(routine.id);

    if (!readRoutines.has(id) || changed.has(id)) {
      invalid.add(routine.id);
    }

    changed.set(id, withLowercaseIds({ ...routine, id }));
  }

  for (const removedId of removedIds) {
    const id = lowercaseId(removedId);

    if (!readRoutines.has(id) || removed.has(id) || changed.has(id)) {
      invalid.add(removedId);
    }

    removed.add(id);
  }

  if (invalid.size > 0) {
    return { invalid: [...invalid] };
  }

  const changes = noChanges();
  const routines: SavedPlanRoutine[] = [];

  for (const routine of planRoutines) {
    if (removed.has(routine.id)) {
      changes.routinesRemoved += 1;
      changes.exercisesRemoved += routine.exercises.length;
      changes.setsRemoved += countSets(routine);
      continue;
    }

    const sent = changed.get(routine.id);

    if (sent === undefined) {
      routines.push(savedRoutineOf(routine));
      continue;
    }

    if (countRoutineChange(changes, routine, sent)) {
      changes.routinesChanged += 1;
    }

    routines.push(sent);
  }

  for (const routine of added) {
    changes.routinesAdded += 1;
    changes.exercisesAdded += routine.exercises.length;
    changes.setsAdded += countSets(routine);
    routines.push(routine);
  }

  return { changes, routines };
};

/** The Plan's details with the proposal's changed ones over them. */
const mergedDetails = (
  plan: PlanDetail,
  details: PlanProposalDetails
): Omit<SavedPlanWithRoutines, "routines"> => ({
  description: details.description ?? plan.description ?? undefined,
  experience_level:
    details.experience_level === undefined
      ? plan.experience_level
      : details.experience_level,
  frequency: details.frequency ?? plan.frequency,
  goal: details.goal === undefined ? plan.goal : details.goal,
  name: details.name ?? plan.name ?? "",
  note: details.note === undefined ? plan.note : details.note,
  place: details.place === undefined ? plan.place : details.place,
  workout_duration:
    details.workout_duration === undefined
      ? plan.workout_duration
      : details.workout_duration,
});

/**
 * Takes ROW EXCLUSIVE on every table the save writes, in `deleteUserData`'s
 * order, so it queues behind an account deletion before it holds a row the
 * deletion needs. Then locks the Plan row, its Routines, their Routine
 * Exercises and their sets
 * (`FOR NO KEY UPDATE`), in the order `savePlan` and Arnold's edits take
 * them, so the Plan read after them is the one the save writes over: an
 * Arnold edit, a finish or a Plan Update waits until this transaction ends. False for a
 * missing, soft-deleted or another User's Plan.
 */
const lockPlan = async (tx: Transaction, userId: string, planId: string) => {
  // Table locks first, in deleteUserData's order: taken after a row lock, an
  // account deletion holding them would wait on that row while the save's
  // writes wait on the deletion
  await tx.execute(sql`
    lock table ${plans}, ${workoutSessions}, ${routinesTable},
      ${routineExercisesTable}, ${routineExerciseSetsTable}, ${weeklyGoalChanges}
    in row exclusive mode
  `);

  const [locked] = await tx
    .select({ id: plans.id })
    .from(plans)
    .where(
      and(
        eq(plans.userId, userId),
        isNull(plans.deletedAt),
        eq(plans.id, planId)
      )
    )
    .for("no key update");

  if (locked === undefined) {
    return false;
  }

  const routineRows = await tx
    .select({ id: routinesTable.id })
    .from(routinesTable)
    .where(eq(routinesTable.planId, planId))
    .orderBy(routinesTable.id)
    .for("no key update");

  if (routineRows.length === 0) {
    return true;
  }

  const exerciseRows = await tx
    .select({ id: routineExercisesTable.id })
    .from(routineExercisesTable)
    .where(
      inArray(
        routineExercisesTable.routineId,
        routineRows.map((routine) => routine.id)
      )
    )
    .orderBy(routineExercisesTable.id)
    .for("no key update");

  // Arnold's set target edit locks only the set itself
  if (exerciseRows.length > 0) {
    await tx
      .select({ id: routineExerciseSetsTable.id })
      .from(routineExerciseSetsTable)
      .where(
        inArray(
          routineExerciseSetsTable.routineExerciseId,
          exerciseRows.map((exercise) => exercise.id)
        )
      )
      .orderBy(routineExerciseSetsTable.id)
      .for("no key update");
  }

  return true;
};

/**
 * A proposal's list under whichever of its two names it came (ADR 0029):
 * both at once is a caller's mistake, so it throws rather than guess.
 */
const eitherName = <T>(
  current: T[] | undefined,
  old: T[] | undefined,
  names: string
): T[] => {
  if (current !== undefined && old !== undefined) {
    throw new Error(`A Plan Proposal takes ${names}, not both`);
  }

  return current ?? old ?? [];
};

/**
 * Saves a Plan Proposal that changes one of the User's Plans (ADR 0027), in
 * `tx` from `asUser`. It locks and reads the Plan as the whole-Plan save
 * does; when the Plan's marker isn't the one the proposal was made from, it
 * answers `plan_changed` and writes nothing. Otherwise it merges the
 * proposal into the Plan and saves the result through `savePlan` in the same
 * transaction, so kept rows keep their ids, Covers and Workout Sessions, and
 * new Routines get theirs from `coverNewRoutines` (or `coverNewWorkouts`). A
 * missing, soft-deleted or another User's Plan is `not_found`; an id that
 * isn't the Plan's is `invalid_ids`, as `savePlan` answers them.
 *
 * The changed Routines come under `routines` or `workouts`, the removed ones
 * under `removedRoutineIds` or `removedWorkoutIds` (ADR 0029); both names of
 * one list throws, before anything is locked.
 *
 * The answer counts what changed across the whole Plan: a new Routine's
 * Exercises and sets count as added, a removed one's as removed.
 */
export const savePlanProposal = async (
  tx: Transaction,
  userId: string,
  planId: string,
  {
    details = {},
    planVersion: readVersion,
    removedRoutineIds,
    removedWorkoutIds,
    routines,
    workouts,
  }: PlanProposal,
  options: SavePlanOptions = {}
): Promise<SavePlanProposalResult> => {
  const sentRoutines = eitherName(
    routines,
    workouts,
    "`routines` or `workouts`"
  );

  const removedIds = eitherName(
    removedRoutineIds,
    removedWorkoutIds,
    "`removedRoutineIds` or `removedWorkoutIds`"
  );

  if (!(await lockPlan(tx, userId, planId))) {
    return { status: "not_found" };
  }

  const plan = await getPlan(tx, userId, planId);

  if (plan === null) {
    return { status: "not_found" };
  }

  if (planVersion(plan) !== readVersion) {
    return { status: "plan_changed" };
  }

  const merged = merge(
    plan.routines ?? plan.workouts,
    sentRoutines,
    removedIds
  );

  if ("invalid" in merged) {
    return { ids: merged.invalid, status: "invalid_ids" };
  }

  if (merged.routines.length === 0) {
    return { status: "no_workouts" };
  }

  const saved = await savePlan(
    tx,
    userId,
    planId,
    { ...mergedDetails(plan, details), routines: merged.routines },
    options
  );

  if (saved.status !== "saved") {
    return saved;
  }

  return {
    changes: answeredChanges(merged.changes),
    planId: saved.plan.id,
    status: "saved",
  };
};
