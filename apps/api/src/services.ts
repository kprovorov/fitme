import {
  asUser,
  personalRecords,
  plans,
  profiles,
  weeklyGoalChanges,
  routineExerciseSets,
  routineExercises,
  workoutExerciseSets,
  workoutExercises,
  workouts,
  routines,
} from "@fitme/db";
import type { Transaction } from "@fitme/db";
import { getExerciseHistory } from "@fitme/services/exercise-history";
import type {
  ExerciseHistoryEntry,
  ExerciseHistoryQuery,
} from "@fitme/services/exercise-history";
import {
  listExerciseNotes,
  setExerciseNote,
} from "@fitme/services/exercise-notes";
import type {
  ExerciseNote,
  SetExerciseNoteResult,
} from "@fitme/services/exercise-notes";
import { getLifetimeTotals } from "@fitme/services/lifetime-totals";
import type { LifetimeTotals } from "@fitme/services/lifetime-totals";
import {
  applyPlanUpdate,
  previewPlanUpdate,
} from "@fitme/services/plan-update";
import type { PlanUpdate } from "@fitme/services/plan-update";
import {
  activatePlan,
  createPlan,
  deletePlan,
  getActivePlan,
  getPlan,
  listPlans,
  savePlan,
  updatePlan,
} from "@fitme/services/plans";
import type {
  CreatePlanOptions,
  DeletedPlan,
  NewPlanWithRoutines,
  PlanMetadata,
  PlanRow,
  PlanRoutine,
  RoutineSummary,
  SavedPlanWithRoutines,
} from "@fitme/services/plans";
import {
  getProfile,
  lockProfileUnits,
  replaceProfile,
  updateProfile,
} from "@fitme/services/profile";
import type {
  ProfileChanges,
  ProfileUnits,
  ProfileWithUnits,
  WholeProfile,
} from "@fitme/services/profile";
import { getWeeklyGoals } from "@fitme/services/weekly-goals";
import type { WeeklyGoals } from "@fitme/services/weekly-goals";
import {
  addExerciseToWorkout,
  addSetToWorkoutExercise,
  deleteWorkout,
  finishWorkout,
  getWorkout,
  listWorkouts,
  logSet,
  removeExerciseFromWorkout,
  removeSetFromWorkout,
  replaceExerciseInWorkout,
  setWorkoutSetNote,
  startWorkout,
  withPersonalRecords,
  withPreviousSets,
} from "@fitme/services/workouts";
import type {
  AddExerciseToWorkoutInput,
  AddExerciseToWorkoutResult,
  AddSetToWorkoutExerciseInput,
  AddSetToWorkoutExerciseResult,
  FinishWorkoutResult,
  ListWorkoutsOptions,
  LogSetInput,
  LogSetResult,
  RemoveExerciseFromWorkoutResult,
  RemoveSetFromWorkoutResult,
  ReplaceExerciseInWorkoutInput,
  ReplaceExerciseInWorkoutResult,
  SetWorkoutSetNoteResult,
  StartWorkoutResult,
  WorkoutDetail,
  WithPersonalRecords,
  WorkoutSummary,
  WorkoutWithPreviousSets,
} from "@fitme/services/workouts";
import { sql } from "drizzle-orm";

/**
 * The User tables a write may touch, in deleteUserData's lock order (its
 * LOCKED_TABLES, without arnold_sessions): a Plan write or a finish records
 * the Weekly goal last.
 */
const USER_TABLES = sql.join(
  [
    profiles,
    plans,
    workouts,
    routines,
    routineExercises,
    routineExerciseSets,
    workoutExercises,
    workoutExerciseSets,
    personalRecords,
    weeklyGoalChanges,
  ],
  sql`, `
);

/**
 * A read carrying weights, with the unit they're stored in: the User's
 * Profile's (`kg` without a Profile), locked in the same transaction before
 * the read, so no conversion can commit in between.
 */
export interface Weighed<T> {
  value: T;
  weightUnit: ProfileUnits["weight"];
}

/** A Plan in full as the facade answers it: its Routines under `routines` (ADR 0029). */
export type PlanInFull = PlanRow & { routines: PlanRoutine[] };

/** A Plan summary as the facade answers it: its Routines under `routines`, as `PlanInFull`. */
export type ListedPlan = PlanRow & { routines: RoutineSummary[] };

/** What saving a whole Plan answers, the saved Plan in full as `PlanInFull`. */
export type SavedPlanAnswer =
  | { plan: PlanInFull; status: "saved" }
  | { ids: string[]; status: "invalid_ids" }
  | { status: "not_found" };

/**
 * A Workout in full as the Public API answers it: each Exercise with
 * its Previous sets (ADR 0025), and the Personal records it earned (ADR 0015),
 * both worked out in the same transaction as the Workout; its Routine under
 * `routine` alone.
 */
export type WorkoutInFull = WithPersonalRecords<WorkoutWithPreviousSets>;

/** A start or finish result whose Workout is in full. */
export type WithWorkoutInFull<R> = R extends { workout: WorkoutDetail }
  ? Omit<R, "workout"> & { workout: WorkoutInFull }
  : R;

/**
 * What starting a Workout answers: the Workout in full, or, refused
 * while another Routine's is open, that Routine's name under `routineName`
 * alone (`null` once it's gone).
 */
export type StartWorkoutAnswer =
  | WithWorkoutInFull<Extract<StartWorkoutResult, { status: "started" }>>
  | {
      routineName: string | null;
      workoutId: string;
      status: "workout_in_progress";
    }
  | { status: "not_found" };

/** A page of Workout summaries, each with its Routine under `routine`. */
export interface ListedWorkouts {
  workouts: WorkoutSummary[];
  total: number;
}

/** A Plan Update, its Routine under `routine` alone. */
export type PlanUpdateAnswer = PlanUpdate;

/** A page of an Exercise's history, each entry with its Routine under `routine` alone. */
export interface ExerciseHistoryAnswer {
  entries: ExerciseHistoryEntry[];
  /** How many entries match, across every page. */
  total: number;
}

/**
 * The services a verified User's requests call, each bound to that User and
 * run in its own `asUser` transaction (ADR 0003, ADR 0004). Routes never pass
 * a User id: it comes from the verified caller the services were built for.
 */
export interface UserServices {
  /**
   * Makes a live Plan of the User the active one, every other Plan of theirs
   * inactive; the Plan in full, or `null` with nothing changed (missing,
   * deleted, foreign).
   */
  activatePlan: (planId: string) => Promise<Weighed<PlanInFull> | null>;
  /**
   * Appends an Exercise, with no sets, after the last one of the User's open
   * Workout; a finished one is left as it was. Its Exercise slug is
   * checked before, not here (ADR 0010).
   */
  addExerciseToWorkout: (
    input: AddExerciseToWorkoutInput
  ) => Promise<Weighed<AddExerciseToWorkoutResult>>;
  /**
   * Appends a logged set to a Workout Exercise of the User's open
   * Workout, its weight in the User's unit; a finished one is left as
   * it was.
   */
  addSetToWorkoutExercise: (
    input: AddSetToWorkoutExerciseInput
  ) => Promise<Weighed<AddSetToWorkoutExerciseResult>>;
  /**
   * Applies the Plan Update of one of the User's Workouts (its
   * Exercise changes) in one transaction and answers what it applied; once
   * applied, no changes. `null` when the User has no such Workout.
   */
  applyPlanUpdate: (workoutId: string) => Promise<PlanUpdateAnswer | null>;
  /**
   * Creates a Plan with its Routines, Exercises and sets in one transaction,
   * active unless `activate: false`; the Plan in full. Its Exercise slugs are
   * checked before, not here (ADR 0010).
   */
  createPlan: (
    plan: NewPlanWithRoutines,
    options: CreatePlanOptions
  ) => Promise<Weighed<PlanInFull>>;
  /**
   * Soft-deletes a Plan of the User (its Workouts stay); one already
   * deleted answers `alreadyDeleted`, and `null` means the User never had it.
   */
  deletePlan: (planId: string) => Promise<DeletedPlan | null>;
  /** Deletes one of the User's Workouts; false when none matched. */
  deleteWorkout: (workoutId: string) => Promise<boolean>;
  /**
   * Finishes one of the User's Workouts and moves its Routine to the
   * end of the Plan's rotation; a repeat changes nothing (`alreadyFinished`).
   * The Workout comes back in full, with the Personal records the finish
   * awarded (a repeat's are the first finish's).
   */
  finishWorkout: (
    workoutId: string
  ) => Promise<Weighed<WithWorkoutInFull<FinishWorkoutResult>>>;
  /** The active Plan in full, or `null` with none. */
  getActivePlan: () => Promise<Weighed<PlanInFull> | null>;
  /**
   * A page of the User's logged sets for one Exercise, newest Workout
   * first, their weights in the User's unit; an unknown slug is an empty page.
   */
  getExerciseHistory: (
    query: ExerciseHistoryQuery
  ) => Promise<Weighed<ExerciseHistoryAnswer>>;
  /**
   * The User's Lifetime totals over their qualifying Workouts (finished,
   * with a set with positive reps), the volume in `weight_unit`.
   */
  getLifetimeTotals: () => Promise<LifetimeTotals>;
  /** A live Plan of the User in full, or `null` (missing, deleted, foreign). */
  getPlan: (planId: string) => Promise<Weighed<PlanInFull> | null>;
  getProfile: () => Promise<ProfileWithUnits | null>;
  /** Retained Weekly goals, oldest first, and the lifetime streak in the device timezone. */
  getWeeklyGoals: (timeZone: string) => Promise<WeeklyGoals>;
  /**
   * One of the User's Workouts in full, each Exercise with its
   * Previous sets, with its Personal records, or `null` (missing, foreign).
   */
  getWorkout: (workoutId: string) => Promise<Weighed<WorkoutInFull> | null>;
  /** Every Exercise note of the User, by Exercise slug. */
  listExerciseNotes: () => Promise<ExerciseNote[]>;
  listPlans: () => Promise<ListedPlan[]>;
  /** A page of the User's Workouts, their volumes in the User's unit. */
  listWorkouts: (
    options: ListWorkoutsOptions
  ) => Promise<Weighed<ListedWorkouts>>;
  /** Logs one set of the User's open Workout, its weight in the User's unit. */
  logSet: (input: LogSetInput) => Promise<Weighed<LogSetResult>>;
  /**
   * The Plan Update of one of the User's Workouts (its Exercise
   * changes), writing nothing; `null` when the User has no such Workout.
   */
  previewPlanUpdate: (workoutId: string) => Promise<PlanUpdateAnswer | null>;
  /**
   * Removes an Exercise, with its sets, from the User's open Workout,
   * leaving the others' `order`; a finished one is left as it was.
   */
  removeExerciseFromWorkout: (
    workoutExerciseId: string
  ) => Promise<RemoveExerciseFromWorkoutResult>;
  /**
   * Removes a set from the User's open Workout, leaving the others'
   * `order` (ADR 0023); a finished one is left as it was.
   */
  removeSetFromWorkout: (setId: string) => Promise<RemoveSetFromWorkoutResult>;
  /**
   * Replaces the Exercise of a Workout Exercise of the User's open
   * Workout and zeroes its sets' targets; a finished one is left as it
   * was. Its Exercise slug is checked before, not here (ADR 0010).
   */
  replaceExerciseInWorkout: (
    input: ReplaceExerciseInWorkoutInput
  ) => Promise<Weighed<ReplaceExerciseInWorkoutResult>>;
  /**
   * Creates the Profile (`created: true`) or replaces it as `updateProfile`
   * with every field would, converting to a new measurement system first.
   */
  replaceProfile: (
    profile: WholeProfile
  ) => Promise<{ created: boolean; profile: ProfileWithUnits }>;
  /**
   * Saves a whole live Plan of the User, keeping the ids it's sent with
   * (ADR 0016): kept rows are updated in place, new ones created, left-out
   * ones deleted; the Plan in full, or `not_found` / `invalid_ids` with
   * nothing changed. Its Exercise slugs are checked before, not here
   * (ADR 0010).
   */
  savePlan: (
    planId: string,
    plan: SavedPlanWithRoutines
  ) => Promise<Weighed<SavedPlanAnswer>>;
  /**
   * Sets the User's note on one Exercise, cleaned (blank clears it); the last
   * save wins. Its Exercise slug is checked before, not here (ADR 0010).
   */
  setExerciseNote: (input: {
    exerciseSlug: string;
    note: string;
  }) => Promise<SetExerciseNoteResult>;
  /**
   * Sets the User's note on one logged set, cleaned (blank clears it), open
   * or finished Workout alike; the last save wins. The set comes
   * back with its weight in the User's unit.
   */
  setWorkoutSetNote: (input: {
    note: string;
    setId: string;
  }) => Promise<Weighed<SetWorkoutSetNoteResult>>;
  /**
   * Starts a Workout for one of the User's Routines (of a live Plan),
   * or resumes the one already open for it (`resumed`).
   */
  startWorkout: (routineId: string) => Promise<Weighed<StartWorkoutAnswer>>;
  /**
   * Changes only the given metadata fields of a live Plan of the User; its
   * Routines and their ids stay. The Plan in full, or `null` with nothing
   * changed (missing, deleted, foreign).
   */
  updatePlan: (
    planId: string,
    changes: Partial<PlanMetadata>
  ) => Promise<Weighed<PlanInFull> | null>;
  /** The updated Profile, or `null` with nothing changed without one. */
  updateProfile: (changes: ProfileChanges) => Promise<ProfileWithUnits | null>;
}

/**
 * Builds the services for a verified User id, or returns `null` when the API
 * isn't configured for the database.
 */
export type ServicesFactory = (userId: string) => UserServices | null;

/** Services on the `fitme` login through the pooler (`FITME_DATABASE_URL`). */
export const createServicesFromEnv: ServicesFactory = (userId) => {
  if (!process.env.FITME_DATABASE_URL) {
    return null;
  }

  /** `run`, after locking the units its weights are in (and `before`, first). */
  const inUnits = <T>(
    run: (tx: Transaction) => Promise<T>,
    { before }: { before?: (tx: Transaction) => Promise<void> } = {}
  ) =>
    asUser(userId, async (tx): Promise<Weighed<T>> => {
      await before?.(tx);
      const units = await lockProfileUnits(tx, userId);

      return { value: await run(tx), weightUnit: units?.weight ?? "kg" };
    });

  /**
   * Locks the tables a write touches, before the Profile row lock: an account
   * deletion holds those tables and then deletes that row, so asking for
   * them after it would deadlock. Waiting for them up front holds nothing.
   */
  const write = {
    before: async (tx: Transaction): Promise<void> => {
      await tx.execute(sql`lock table ${USER_TABLES} in row exclusive mode`);
    },
  };

  /**
   * `workout` in full: its Previous sets and its Personal records, read in
   * `tx` after the Profile units were locked, so their weights are in the
   * answer's unit.
   */
  const inFull = async (
    tx: Transaction,
    workout: WorkoutDetail
  ): Promise<WorkoutInFull> =>
    await withPersonalRecords(
      tx,
      userId,
      await withPreviousSets(tx, userId, workout)
    );

  /** `read` (or a write, with `write`) in its units, or `null` when it finds nothing. */
  const weighed = async <T>(
    read: (tx: Transaction) => Promise<T | null>,
    options?: typeof write
  ) => {
    const { value, weightUnit } = await inUnits(read, options);

    return value === null ? null : { value, weightUnit };
  };

  /** A weighed Plan read (or write), its Routines under `routines`. */
  const weighedPlan = (
    read: (tx: Transaction) => Promise<PlanInFull | null>,
    options?: typeof write
  ): Promise<Weighed<PlanInFull> | null> => weighed(read, options);

  return {
    // Activated and read back in one transaction, so the answer is the Plan
    // this request activated.
    activatePlan: (planId) =>
      weighedPlan(
        async (tx) =>
          (await activatePlan(tx, userId, planId))
            ? await getPlan(tx, userId, planId)
            : null,
        write
      ),
    addExerciseToWorkout: (input) =>
      inUnits((tx) => addExerciseToWorkout(tx, userId, input), write),
    addSetToWorkoutExercise: (input) =>
      inUnits((tx) => addSetToWorkoutExercise(tx, userId, input), write),
    // The service takes its own table locks and reads the unit itself.
    applyPlanUpdate: (workoutId) =>
      asUser(userId, (tx) => applyPlanUpdate(tx, userId, workoutId)),
    createPlan: (plan, options) =>
      inUnits((tx) => createPlan(tx, userId, plan, options), write),
    deletePlan: (planId) =>
      asUser(userId, (tx) => deletePlan(tx, userId, planId)),
    deleteWorkout: (workoutId) =>
      asUser(userId, (tx) => deleteWorkout(tx, workoutId)),
    finishWorkout: (workoutId) =>
      inUnits(async (tx) => {
        const result = await finishWorkout(tx, workoutId);

        return result.status === "finished"
          ? { ...result, workout: await inFull(tx, result.workout) }
          : result;
      }, write),
    getActivePlan: () => weighedPlan((tx) => getActivePlan(tx, userId)),
    getExerciseHistory: (query) =>
      inUnits((tx) => getExerciseHistory(tx, userId, query)),
    // The service locks the Profile units first and answers the unit itself.
    getLifetimeTotals: () =>
      asUser(userId, (tx) => getLifetimeTotals(tx, userId)),
    getPlan: (planId) => weighedPlan((tx) => getPlan(tx, userId, planId)),
    getProfile: () => asUser(userId, (tx) => getProfile(tx, userId)),
    getWeeklyGoals: (timeZone) =>
      asUser(userId, (tx) => getWeeklyGoals(tx, userId, timeZone)),
    getWorkout: (workoutId) =>
      weighed(async (tx) => {
        const workout = await getWorkout(tx, workoutId);

        return workout && (await inFull(tx, workout));
      }),
    listExerciseNotes: () =>
      asUser(userId, (tx) => listExerciseNotes(tx, userId)),
    listPlans: () => asUser(userId, (tx) => listPlans(tx, userId)),
    listWorkouts: (options) => inUnits((tx) => listWorkouts(tx, options)),
    logSet: (input) => inUnits((tx) => logSet(tx, input), write),
    // The service takes its own table locks and reads the unit itself.
    previewPlanUpdate: (workoutId) =>
      asUser(userId, (tx) => previewPlanUpdate(tx, userId, workoutId)),
    removeExerciseFromWorkout: (workoutExerciseId) =>
      asUser(userId, async (tx) => {
        await write.before(tx);

        return await removeExerciseFromWorkout(tx, userId, workoutExerciseId);
      }),
    removeSetFromWorkout: (setId) =>
      asUser(userId, async (tx) => {
        await write.before(tx);

        return await removeSetFromWorkout(tx, userId, setId);
      }),
    replaceExerciseInWorkout: (input) =>
      inUnits((tx) => replaceExerciseInWorkout(tx, userId, input), write),
    replaceProfile: (profile) =>
      asUser(userId, (tx) => replaceProfile(tx, userId, profile)),
    savePlan: (planId, plan) =>
      inUnits((tx) => savePlan(tx, userId, planId, plan), write),
    // The service takes its own lock: exercise_notes, the last table of
    // deleteUserData's order and the only one it touches, so it never waits
    // on a table an account deletion took after it.
    setExerciseNote: (input) =>
      asUser(userId, (tx) => setExerciseNote(tx, userId, input)),
    // Every User table first, then the Profile row (as logSet), so it queues
    // behind an account deletion instead of deadlocking with one; the
    // service's own Workout table locks are then already held.
    setWorkoutSetNote: (input) =>
      inUnits((tx) => setWorkoutSetNote(tx, userId, input), write),
    startWorkout: (routineId) =>
      inUnits(async (tx): Promise<StartWorkoutAnswer> => {
        const result = await startWorkout(tx, routineId);

        if (result.status === "started") {
          return { ...result, workout: await inFull(tx, result.workout) };
        }

        return result;
      }, write),
    // Metadata only: never `routines`, so Routine ids stay.
    updatePlan: (planId, changes) =>
      weighedPlan((tx) => updatePlan(tx, userId, planId, changes), write),
    updateProfile: (changes) =>
      asUser(userId, (tx) => updateProfile(tx, userId, changes)),
  };
};
