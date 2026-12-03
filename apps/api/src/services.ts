import {
  asUser,
  personalRecords,
  plans,
  profiles,
  weeklyGoalChanges,
  routineExerciseSets,
  routineExercises,
  workoutSessionExerciseSets,
  workoutSessionExercises,
  workoutSessions,
  routines,
} from "@fitme/db";
import type { Transaction } from "@fitme/db";
import {
  listExerciseNotes,
  setExerciseNote,
} from "@fitme/services/exercise-notes";
import type {
  ExerciseNote,
  SetExerciseNoteResult,
} from "@fitme/services/exercise-notes";
import { getExerciseHistory } from "@fitme/services/exercises";
import type {
  ExerciseHistoryEntry,
  ExerciseHistoryQuery,
} from "@fitme/services/exercises";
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
  CoverNewRoutines,
  CreatePlanOptions,
  DeletedPlan,
  NewPlanWithRoutines,
  PlanMetadata,
  PlanRow,
  PlanRoutine,
  PlanRoutineInput,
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
  addExerciseToWorkoutSession,
  addSetToWorkoutSessionExercise,
  deleteWorkoutSession,
  finishWorkoutSession,
  getWorkoutSession,
  listWorkoutSessions,
  logSet,
  removeExerciseFromWorkoutSession,
  removeSetFromWorkoutSession,
  replaceExerciseInWorkoutSession,
  setWorkoutSessionSetNote,
  startWorkoutSession,
  withPersonalRecords,
  withPreviousSets,
} from "@fitme/services/workout-sessions";
import type {
  AddExerciseToWorkoutSessionInput,
  AddExerciseToWorkoutSessionResult,
  AddSetToWorkoutSessionExerciseInput,
  AddSetToWorkoutSessionExerciseResult,
  FinishWorkoutSessionResult,
  ListWorkoutSessionsOptions,
  LogSetInput,
  LogSetResult,
  RemoveExerciseFromWorkoutSessionResult,
  RemoveSetFromWorkoutSessionResult,
  ReplaceExerciseInWorkoutSessionInput,
  ReplaceExerciseInWorkoutSessionResult,
  SetWorkoutSessionSetNoteResult,
  StartWorkoutSessionResult,
  WorkoutSessionDetail,
  WithPersonalRecords,
  WorkoutSessionSummary,
  WorkoutSessionWithPreviousSets,
} from "@fitme/services/workout-sessions";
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
    workoutSessions,
    routines,
    routineExercises,
    routineExerciseSets,
    workoutSessionExercises,
    workoutSessionExerciseSets,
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

/**
 * A Plan in full as the facade answers it: its Routines under `routines`
 * (ADR 0029). Until the services' contract their answer also carries the old
 * name, which this type leaves out and nothing here reads; the routes answer
 * it from `routines` where the contract still has it.
 */
export type PlanInFull = PlanRow & { routines: PlanRoutine[] };

/** A Plan summary as the facade answers it: its Routines under `routines`, as `PlanInFull`. */
export type ListedPlan = PlanRow & { routines: RoutineSummary[] };

/** What saving a whole Plan answers, the saved Plan in full as `PlanInFull`. */
export type SavedPlanAnswer =
  | { plan: PlanInFull; status: "saved" }
  | { ids: string[]; status: "invalid_ids" }
  | { status: "not_found" };

/**
 * A Plan the services answered, its Routines under `routines`: read by name,
 * since until the services' contract (ADR 0029) they answer `routines` as a
 * twin no spread keeps.
 */
const underRoutines = <P extends { routines?: unknown[] }>(
  plan: P
): Omit<P, "routines"> & { routines: Exclude<P["routines"], undefined> } => {
  const { routines: answered, ...rest } = plan;

  if (answered === undefined) {
    throw new Error("The services answered a Plan without its `routines`");
  }

  // SAFETY: narrowed from undefined above; TS can't narrow an indexed access on a type parameter.
  return { ...rest, routines: answered as Exclude<P["routines"], undefined> };
};

/**
 * An answer naming a Workout Session's Routine (a Workout Session, its
 * summary, a Plan Update, an Exercise history entry) as the facade answers
 * it: its Routine under `routine` (ADR 0029). The type leaves out `workout`,
 * the old name, which the services answer beside it until their contract and
 * nothing here reads; the routes answer it from `routine` where the contract
 * still has it.
 */
export type UnderRoutine<T extends { routine?: unknown }> = Omit<
  T,
  "routine" | "workout"
> & { routine: Exclude<T["routine"], undefined> };

/**
 * An answer of the services naming a Workout Session's Routine, under
 * `routine`: read by name, since until the services' contract (ADR 0029)
 * they answer `routine` as a twin no spread keeps.
 */
const underRoutine = <T extends { routine?: unknown }>(
  answer: T
): Omit<T, "routine"> & { routine: Exclude<T["routine"], undefined> } => {
  const { routine, ...rest } = answer;

  if (routine === undefined) {
    throw new Error("The services answered without its `routine`");
  }

  // SAFETY: narrowed from undefined above; TS can't narrow an indexed access on a type parameter.
  return { ...rest, routine: routine as Exclude<T["routine"], undefined> };
};

/**
 * A Workout Session in full as the Public API answers it: each Exercise with
 * its Previous sets (ADR 0025), and the Personal records it earned (ADR 0015),
 * both worked out in the same transaction as the session; its Routine under
 * `routine` alone.
 */
export type WorkoutSessionInFull = UnderRoutine<
  WithPersonalRecords<WorkoutSessionWithPreviousSets>
>;

/** A start or finish result whose Workout Session is in full. */
export type WithSessionInFull<R> = R extends { session: WorkoutSessionDetail }
  ? Omit<R, "session"> & { session: WorkoutSessionInFull }
  : R;

/**
 * What starting a Workout Session answers: the session in full, or, refused
 * while another Routine's is open, that Routine's name under `routineName`
 * alone (`null` once it's gone).
 */
export type StartWorkoutSessionAnswer =
  | WithSessionInFull<Extract<StartWorkoutSessionResult, { status: "started" }>>
  | {
      routineName: string | null;
      sessionId: string;
      status: "session_in_progress";
    }
  | { status: "not_found" };

/** A page of Workout Session summaries, each with its Routine under `routine`. */
export interface ListedWorkoutSessions {
  sessions: UnderRoutine<WorkoutSessionSummary>[];
  total: number;
}

/** A Plan Update, its Routine under `routine` alone. */
export type PlanUpdateAnswer = UnderRoutine<PlanUpdate>;

/** A page of an Exercise's history, each entry with its Routine under `routine` alone. */
export interface ExerciseHistoryAnswer {
  entries: UnderRoutine<ExerciseHistoryEntry>[];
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
   * Workout Session; a finished one is left as it was. Its Exercise slug is
   * checked before, not here (ADR 0010).
   */
  addExerciseToWorkoutSession: (
    input: AddExerciseToWorkoutSessionInput
  ) => Promise<Weighed<AddExerciseToWorkoutSessionResult>>;
  /**
   * Appends a logged set to a Workout Session Exercise of the User's open
   * Workout Session, its weight in the User's unit; a finished one is left as
   * it was.
   */
  addSetToWorkoutSessionExercise: (
    input: AddSetToWorkoutSessionExerciseInput
  ) => Promise<Weighed<AddSetToWorkoutSessionExerciseResult>>;
  /**
   * Applies the Plan Update of one of the User's Workout Sessions (its
   * Exercise changes) in one transaction and answers what it applied; once
   * applied, no changes. `null` when the User has no such Workout Session.
   */
  applyPlanUpdate: (sessionId: string) => Promise<PlanUpdateAnswer | null>;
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
   * Soft-deletes a Plan of the User (its Workout Sessions stay); one already
   * deleted answers `alreadyDeleted`, and `null` means the User never had it.
   */
  deletePlan: (planId: string) => Promise<DeletedPlan | null>;
  /** Deletes one of the User's Workout Sessions; false when none matched. */
  deleteWorkoutSession: (sessionId: string) => Promise<boolean>;
  /**
   * Finishes one of the User's Workout Sessions and moves its Routine to the
   * end of the Plan's rotation; a repeat changes nothing (`alreadyFinished`).
   * The session comes back in full, with the Personal records the finish
   * awarded (a repeat's are the first finish's).
   */
  finishWorkoutSession: (
    sessionId: string
  ) => Promise<Weighed<WithSessionInFull<FinishWorkoutSessionResult>>>;
  /** The active Plan in full, or `null` with none. */
  getActivePlan: () => Promise<Weighed<PlanInFull> | null>;
  /**
   * A page of the User's logged sets for one Exercise, newest Workout Session
   * first, their weights in the User's unit; an unknown slug is an empty page.
   */
  getExerciseHistory: (
    query: ExerciseHistoryQuery
  ) => Promise<Weighed<ExerciseHistoryAnswer>>;
  /**
   * The User's Lifetime totals over their qualifying Workout Sessions (finished,
   * with a set with positive reps), the volume in `weight_unit`.
   */
  getLifetimeTotals: () => Promise<LifetimeTotals>;
  /** A live Plan of the User in full, or `null` (missing, deleted, foreign). */
  getPlan: (planId: string) => Promise<Weighed<PlanInFull> | null>;
  getProfile: () => Promise<ProfileWithUnits | null>;
  /** Retained Weekly goals, oldest first, and the lifetime streak in the device timezone. */
  getWeeklyGoals: (timeZone: string) => Promise<WeeklyGoals>;
  /**
   * One of the User's Workout Sessions in full, each Exercise with its
   * Previous sets, with its Personal records, or `null` (missing, foreign).
   */
  getWorkoutSession: (
    sessionId: string
  ) => Promise<Weighed<WorkoutSessionInFull> | null>;
  /** Every Exercise note of the User, by Exercise slug. */
  listExerciseNotes: () => Promise<ExerciseNote[]>;
  listPlans: () => Promise<ListedPlan[]>;
  /** A page of the User's Workout Sessions, their volumes in the User's unit. */
  listWorkoutSessions: (
    options: ListWorkoutSessionsOptions
  ) => Promise<Weighed<ListedWorkoutSessions>>;
  /** Logs one set of the User's open Workout Session, its weight in the User's unit. */
  logSet: (input: LogSetInput) => Promise<Weighed<LogSetResult>>;
  /**
   * The Plan Update of one of the User's Workout Sessions (its Exercise
   * changes), writing nothing; `null` when the User has no such Workout
   * Session.
   */
  previewPlanUpdate: (sessionId: string) => Promise<PlanUpdateAnswer | null>;
  /**
   * Removes an Exercise, with its sets, from the User's open Workout Session,
   * leaving the others' `order`; a finished one is left as it was.
   */
  removeExerciseFromWorkoutSession: (
    sessionExerciseId: string
  ) => Promise<RemoveExerciseFromWorkoutSessionResult>;
  /**
   * Removes a set from the User's open Workout Session, leaving the others'
   * `order` (ADR 0023); a finished one is left as it was.
   */
  removeSetFromWorkoutSession: (
    setId: string
  ) => Promise<RemoveSetFromWorkoutSessionResult>;
  /**
   * Replaces the Exercise of a Workout Session Exercise of the User's open
   * Workout Session and zeroes its sets' targets; a finished one is left as it
   * was. Its Exercise slug is checked before, not here (ADR 0010).
   */
  replaceExerciseInWorkoutSession: (
    input: ReplaceExerciseInWorkoutSessionInput
  ) => Promise<Weighed<ReplaceExerciseInWorkoutSessionResult>>;
  /**
   * Creates the Profile (`created: true`) or replaces it as `updateProfile`
   * with every field would, converting to a new measurement system first.
   */
  replaceProfile: (
    profile: WholeProfile
  ) => Promise<{ created: boolean; profile: ProfileWithUnits }>;
  /**
   * Replaces every Routine of a live Plan of the User, in rotation order (new
   * ids; metadata and active state stay); the Plan in full, or `null` with
   * nothing changed (missing, deleted, foreign). Its Exercise slugs are
   * checked before, not here (ADR 0010).
   */
  replaceRoutines: (
    planId: string,
    routines: PlanRoutineInput[]
  ) => Promise<Weighed<PlanInFull> | null>;
  /**
   * Saves a whole live Plan of the User, keeping the ids it's sent with
   * (ADR 0016): kept rows are updated in place, new ones created, left-out
   * ones deleted; the Plan in full, or `not_found` / `invalid_ids` with
   * nothing changed. Its Exercise slugs are checked before, not here
   * (ADR 0010); `coverNewRoutines` picks the new Routines' Covers.
   */
  savePlan: (
    planId: string,
    plan: SavedPlanWithRoutines,
    options: { coverNewRoutines: CoverNewRoutines }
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
   * or finished Workout Session alike; the last save wins. The set comes
   * back with its weight in the User's unit.
   */
  setWorkoutSessionSetNote: (input: {
    note: string;
    setId: string;
  }) => Promise<Weighed<SetWorkoutSessionSetNoteResult>>;
  /**
   * Starts a Workout Session for one of the User's Routines (of a live Plan),
   * or resumes the one already open for it (`resumed`).
   */
  startWorkoutSession: (
    routineId: string
  ) => Promise<Weighed<StartWorkoutSessionAnswer>>;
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
   * `session` in full: its Previous sets and its Personal records, read in
   * `tx` after the Profile units were locked, so their weights are in the
   * answer's unit.
   */
  const inFull = async (
    tx: Transaction,
    session: WorkoutSessionDetail
  ): Promise<WorkoutSessionInFull> =>
    underRoutine(
      await withPersonalRecords(
        tx,
        userId,
        await withPreviousSets(tx, userId, session)
      )
    );

  /** `read` (or a write, with `write`) in its units, or `null` when it finds nothing. */
  const weighed = async <T>(
    read: (tx: Transaction) => Promise<T | null>,
    options?: typeof write
  ) => {
    const { value, weightUnit } = await inUnits(read, options);

    return value === null ? null : { value, weightUnit };
  };

  /** A weighed Plan read (or write), its Routines under `routines` alone. */
  const weighedPlan = async (
    read: (
      tx: Transaction
    ) => Promise<(PlanRow & { routines?: PlanRoutine[] }) | null>,
    options?: typeof write
  ): Promise<Weighed<PlanInFull> | null> => {
    const found = await weighed(read, options);

    return found && { ...found, value: underRoutines(found.value) };
  };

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
    addExerciseToWorkoutSession: (input) =>
      inUnits((tx) => addExerciseToWorkoutSession(tx, userId, input), write),
    addSetToWorkoutSessionExercise: (input) =>
      inUnits((tx) => addSetToWorkoutSessionExercise(tx, userId, input), write),
    // The service takes its own table locks and reads the unit itself.
    applyPlanUpdate: async (sessionId) => {
      const applied = await asUser(userId, (tx) =>
        applyPlanUpdate(tx, userId, sessionId)
      );

      return applied && underRoutine(applied);
    },
    createPlan: async (plan, options) => {
      const { value, weightUnit } = await inUnits(
        (tx) => createPlan(tx, userId, plan, options),
        write
      );

      return { value: underRoutines(value), weightUnit };
    },
    deletePlan: (planId) =>
      asUser(userId, (tx) => deletePlan(tx, userId, planId)),
    deleteWorkoutSession: (sessionId) =>
      asUser(userId, (tx) => deleteWorkoutSession(tx, sessionId)),
    finishWorkoutSession: (sessionId) =>
      inUnits(async (tx) => {
        const result = await finishWorkoutSession(tx, sessionId);

        return result.status === "finished"
          ? { ...result, session: await inFull(tx, result.session) }
          : result;
      }, write),
    getActivePlan: () => weighedPlan((tx) => getActivePlan(tx, userId)),
    getExerciseHistory: async (query) => {
      const { value, weightUnit } = await inUnits((tx) =>
        getExerciseHistory(tx, userId, query)
      );

      return {
        value: {
          entries: value.entries.map((entry) => underRoutine(entry)),
          total: value.total,
        },
        weightUnit,
      };
    },
    // The service locks the Profile units first and answers the unit itself.
    getLifetimeTotals: () =>
      asUser(userId, (tx) => getLifetimeTotals(tx, userId)),
    getPlan: (planId) => weighedPlan((tx) => getPlan(tx, userId, planId)),
    getProfile: () => asUser(userId, (tx) => getProfile(tx, userId)),
    getWeeklyGoals: (timeZone) =>
      asUser(userId, (tx) => getWeeklyGoals(tx, userId, timeZone)),
    getWorkoutSession: (sessionId) =>
      weighed(async (tx) => {
        const session = await getWorkoutSession(tx, sessionId);

        return session && (await inFull(tx, session));
      }),
    listExerciseNotes: () =>
      asUser(userId, (tx) => listExerciseNotes(tx, userId)),
    listPlans: async () => {
      const found = await asUser(userId, (tx) => listPlans(tx, userId));

      return found.map((plan) => underRoutines(plan));
    },
    listWorkoutSessions: async (options) => {
      const { value, weightUnit } = await inUnits((tx) =>
        listWorkoutSessions(tx, options)
      );

      return {
        value: {
          sessions: value.sessions.map((session) => underRoutine(session)),
          total: value.total,
        },
        weightUnit,
      };
    },
    logSet: (input) => inUnits((tx) => logSet(tx, input), write),
    // The service takes its own table locks and reads the unit itself.
    previewPlanUpdate: async (sessionId) => {
      const previewed = await asUser(userId, (tx) =>
        previewPlanUpdate(tx, userId, sessionId)
      );

      return previewed && underRoutine(previewed);
    },
    removeExerciseFromWorkoutSession: (sessionExerciseId) =>
      asUser(userId, async (tx) => {
        await write.before(tx);

        return await removeExerciseFromWorkoutSession(
          tx,
          userId,
          sessionExerciseId
        );
      }),
    removeSetFromWorkoutSession: (setId) =>
      asUser(userId, async (tx) => {
        await write.before(tx);

        return await removeSetFromWorkoutSession(tx, userId, setId);
      }),
    replaceExerciseInWorkoutSession: (input) =>
      inUnits(
        (tx) => replaceExerciseInWorkoutSession(tx, userId, input),
        write
      ),
    replaceProfile: (profile) =>
      asUser(userId, (tx) => replaceProfile(tx, userId, profile)),
    replaceRoutines: (planId, replacement) =>
      weighedPlan(
        (tx) => updatePlan(tx, userId, planId, { routines: replacement }),
        write
      ),
    savePlan: async (planId, plan, options) => {
      const { value, weightUnit } = await inUnits(
        (tx) => savePlan(tx, userId, planId, plan, options),
        write
      );

      return {
        value:
          value.status === "saved"
            ? { plan: underRoutines(value.plan), status: "saved" }
            : value,
        weightUnit,
      };
    },
    // The service takes its own lock: exercise_notes, the last table of
    // deleteUserData's order and the only one it touches, so it never waits
    // on a table an account deletion took after it.
    setExerciseNote: (input) =>
      asUser(userId, (tx) => setExerciseNote(tx, userId, input)),
    // Every User table first, then the Profile row (as logSet), so it queues
    // behind an account deletion instead of deadlocking with one; the
    // service's own session table locks are then already held.
    setWorkoutSessionSetNote: (input) =>
      inUnits((tx) => setWorkoutSessionSetNote(tx, userId, input), write),
    startWorkoutSession: (routineId) =>
      inUnits(async (tx): Promise<StartWorkoutSessionAnswer> => {
        const result = await startWorkoutSession(tx, routineId);

        if (result.status === "started") {
          return { ...result, session: await inFull(tx, result.session) };
        }

        if (result.status === "session_in_progress") {
          // Read by name: a twin no spread keeps (ADR 0029).
          const { routineName } = result;

          if (routineName === undefined) {
            throw new Error(
              "The services refused a start without its `routineName`"
            );
          }

          return {
            routineName,
            sessionId: result.sessionId,
            status: result.status,
          };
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
