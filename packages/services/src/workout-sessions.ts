import type { Transaction } from "@fitme/db";

import {
  addExerciseToWorkout,
  addSetToWorkoutExercise,
  finishWorkout,
  listWorkouts,
  logSet as logWorkoutSet,
  removeExerciseFromWorkout,
  removeSetFromWorkout,
  replaceExerciseInWorkout,
  startWorkout,
} from "./workouts";
import type {
  AddExerciseToWorkoutInput,
  AddExerciseToWorkoutResult,
  AddSetToWorkoutExerciseInput,
  AddSetToWorkoutExerciseResult,
  FinishWorkoutResult,
  ListWorkoutsOptions,
  LogSetInput,
  LogSetResult as LogWorkoutSetResult,
  RemoveExerciseFromWorkoutResult,
  RemoveSetFromWorkoutResult,
  ReplaceExerciseInWorkoutInput,
  ReplaceExerciseInWorkoutResult,
  StartWorkoutResult,
  WorkoutPage,
} from "./workouts";

/**
 * The Workout services (`./workouts`) under the Workout Session names they had
 * before ADR 0036, for the apps that haven't moved yet. It only translates
 * names, holds no logic of its own, and goes once every app calls `./workouts`.
 */

// Re-exported as they are, renamed where the name changed
export {
  closeForgottenWorkout as closeForgottenWorkoutSession,
  deleteWorkout as deleteWorkoutSession,
  finishForgottenWorkout as finishForgottenWorkoutSession,
  getPreviousSets,
  getWorkout as getWorkoutSession,
  listForgottenWorkouts as listForgottenWorkoutSessions,
  listWorkoutHistory,
  MAX_PREVIOUS_SET_NUMBER,
  setWorkoutSetNote as setWorkoutSessionSetNote,
  withPersonalRecords,
  withPreviousSets,
} from "./workouts";

export type {
  CloseForgottenWorkoutResult as CloseForgottenWorkoutSessionResult,
  FinishForgottenWorkoutResult as FinishForgottenWorkoutSessionResult,
  ListForgottenWorkoutsInput as ListForgottenWorkoutSessionsInput,
  ListWorkoutsOptions as ListWorkoutSessionsOptions,
  LogSetInput,
  PreviousSet,
  RoutineRef,
  SetWorkoutSetNoteInput as SetWorkoutSessionSetNoteInput,
  SetWorkoutSetNoteResult as SetWorkoutSessionSetNoteResult,
  TrainedExercise,
  WithPersonalRecords,
  WorkoutDetail as WorkoutSessionDetail,
  WorkoutExercise as WorkoutSessionExercise,
  WorkoutExerciseWithPreviousSets as WorkoutSessionExerciseWithPreviousSets,
  WorkoutHistoryOptions,
  WorkoutSet as WorkoutSessionSet,
  WorkoutStatus as WorkoutSessionStatus,
  WorkoutStatusFilter as WorkoutSessionStatusFilter,
  WorkoutSummary as WorkoutSessionSummary,
  WorkoutWithPreviousSets as WorkoutSessionWithPreviousSets,
} from "./workouts";

/** What an answer of `./workouts` names differently, with its old name. */
const OLD_KEYS = {
  workout: "session",
  workoutId: "sessionId",
  workouts: "sessions",
} as const;

const OLD_STATUSES = {
  workout_finished: "session_finished",
  workout_in_progress: "session_in_progress",
} as const;

type OldKeys = typeof OLD_KEYS;

type OldStatuses = typeof OLD_STATUSES;

type OldStatus<S> = S extends keyof OldStatuses ? OldStatuses[S] : S;

/** An answer of `./workouts` (each one of a union) under the old names. */
type OldNames<T> = T extends unknown
  ? {
      [
        K in keyof T as K extends keyof OldKeys ? OldKeys[K] : K
      ]: K extends "status" ? OldStatus<T[K]> : T[K];
    }
  : never;

const oldNameOf = (names: Record<string, string>, name: string) =>
  Object.hasOwn(names, name) ? names[name] : name;

/** `answer` under the old names: its own keys and `status`, nothing nested. */
const inOldNames = <T extends object>(answer: T) =>
  // SAFETY: `OldNames` renames by the same two tables this does, every status
  // is a string, and every other key and value goes through as it is.
  Object.fromEntries(
    Object.entries(answer).map(([key, value]: [string, unknown]) => [
      oldNameOf(OLD_KEYS, key),
      key === "status" ? oldNameOf(OLD_STATUSES, String(value)) : value,
    ])
  ) as OldNames<T>;

export type WorkoutSessionPage = OldNames<WorkoutPage>;

export type LogSetResult = OldNames<LogWorkoutSetResult>;

export type AddExerciseToWorkoutSessionInput = Omit<
  AddExerciseToWorkoutInput,
  "workoutId"
> & { sessionId: string };

export type AddExerciseToWorkoutSessionResult =
  OldNames<AddExerciseToWorkoutResult>;

export type RemoveExerciseFromWorkoutSessionResult =
  OldNames<RemoveExerciseFromWorkoutResult>;

export type ReplaceExerciseInWorkoutSessionInput = Omit<
  ReplaceExerciseInWorkoutInput,
  "workoutExerciseId"
> & { sessionExerciseId: string };

export type ReplaceExerciseInWorkoutSessionResult =
  OldNames<ReplaceExerciseInWorkoutResult>;

export type AddSetToWorkoutSessionExerciseInput = Omit<
  AddSetToWorkoutExerciseInput,
  "workoutExerciseId"
> & { sessionExerciseId: string };

export type AddSetToWorkoutSessionExerciseResult =
  OldNames<AddSetToWorkoutExerciseResult>;

export type RemoveSetFromWorkoutSessionResult =
  OldNames<RemoveSetFromWorkoutResult>;

export type StartWorkoutSessionResult = OldNames<StartWorkoutResult>;

export type FinishWorkoutSessionResult = OldNames<FinishWorkoutResult>;

export const listWorkoutSessions = async (
  tx: Transaction,
  options: ListWorkoutsOptions
): Promise<WorkoutSessionPage> => inOldNames(await listWorkouts(tx, options));

export const logSet = async (
  tx: Transaction,
  input: LogSetInput
): Promise<LogSetResult> => inOldNames(await logWorkoutSet(tx, input));

export const addExerciseToWorkoutSession = async (
  tx: Transaction,
  userId: string,
  { exerciseSlug, sessionId }: AddExerciseToWorkoutSessionInput
): Promise<AddExerciseToWorkoutSessionResult> =>
  inOldNames(
    await addExerciseToWorkout(tx, userId, {
      exerciseSlug,
      workoutId: sessionId,
    })
  );

export const removeExerciseFromWorkoutSession = async (
  tx: Transaction,
  userId: string,
  sessionExerciseId: string
): Promise<RemoveExerciseFromWorkoutSessionResult> =>
  inOldNames(await removeExerciseFromWorkout(tx, userId, sessionExerciseId));

export const replaceExerciseInWorkoutSession = async (
  tx: Transaction,
  userId: string,
  { exerciseSlug, sessionExerciseId }: ReplaceExerciseInWorkoutSessionInput
): Promise<ReplaceExerciseInWorkoutSessionResult> =>
  inOldNames(
    await replaceExerciseInWorkout(tx, userId, {
      exerciseSlug,
      workoutExerciseId: sessionExerciseId,
    })
  );

export const addSetToWorkoutSessionExercise = async (
  tx: Transaction,
  userId: string,
  {
    repsCompleted,
    sessionExerciseId,
    weightCompleted,
  }: AddSetToWorkoutSessionExerciseInput
): Promise<AddSetToWorkoutSessionExerciseResult> =>
  inOldNames(
    await addSetToWorkoutExercise(tx, userId, {
      repsCompleted,
      weightCompleted,
      workoutExerciseId: sessionExerciseId,
    })
  );

export const removeSetFromWorkoutSession = async (
  tx: Transaction,
  userId: string,
  setId: string
): Promise<RemoveSetFromWorkoutSessionResult> =>
  inOldNames(await removeSetFromWorkout(tx, userId, setId));

export const startWorkoutSession = async (
  tx: Transaction,
  routineId: string
): Promise<StartWorkoutSessionResult> =>
  inOldNames(await startWorkout(tx, routineId));

export const finishWorkoutSession = async (
  tx: Transaction,
  sessionId: string
): Promise<FinishWorkoutSessionResult> =>
  inOldNames(await finishWorkout(tx, sessionId));
