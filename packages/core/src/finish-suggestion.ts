import type { WorkoutExerciseSet } from "./models";
import { isWorkoutFullyTracked } from "./workouts";
import type { TrackableWorkout } from "./workouts";

type PersistedSet = Pick<WorkoutExerciseSet, "id" | "reps_completed">;

/** A Workout whose sets can be matched against a just-saved set. */
export interface ReconcilableWorkout extends TrackableWorkout {
  exercises: { sets: PersistedSet[] }[];
}

/** Reported after a set mutation has been persisted successfully. */
export interface SetTrackedEvent {
  /**
   * `reps_completed` of the set before the save. `null`/`undefined` means the
   * set was untracked (including a set that did not exist yet); any number,
   * zero included, means the save was an edit of a tracked set.
   */
  previousRepsCompleted: number | null | undefined;
  workoutId: string;
  /** The set as returned by the successful mutation. */
  set: PersistedSet;
}

export interface FinishSuggestionControllerOptions {
  /**
   * Reads the Workout from the server. Must bypass any cache: the result
   * decides whether the save completed the workout.
   */
  loadWorkout: (workoutId: string) => Promise<ReconcilableWorkout>;
  /**
   * Called when `loadWorkout` fails; that save then does not trigger, unless
   * another save arrived during the failed read.
   */
  onError?: (error: Error) => void;
  /**
   * Remembers the Workouts already suggested. Defaults to memory; pass a
   * persistent store to keep the once-per-Workout rule across app restarts.
   */
  suggestedWorkoutStore?: SuggestedWorkoutStore;
}

export interface SuggestedWorkoutStore {
  add: (workoutId: string) => void;
  has: (workoutId: string) => boolean;
}

/**
 * Decides when to suggest finishing a Workout (FIT-55).
 *
 * Integration:
 * - Call `reportSetTracked` from the `onSuccess` of a set create/update
 *   mutation, never on failure. Edits of tracked sets are ignored, and
 *   deletions, additions, loads and finishes are simply not reported.
 * - Every screen that can show the suggestion calls `watch(workoutId)` while
 *   mounted and the returned function on unmount. A Workout is only suggested
 *   while watched, and a suggestion is cleared once its last watcher leaves,
 *   so it never shows up later on a reopened screen.
 * - Read `getSuggestedWorkoutIds()` (subscribe with `subscribe`, e.g. through
 *   `useSyncExternalStore`) and show the suggestion while it contains the
 *   current Workout id.
 * - Call `dismiss(workoutId)` when the suggestion is closed, whichever action
 *   the user took.
 *
 * A Workout is suggested at most once: after it has been suggested, later
 * saves in that Workout (including sets of exercises added afterwards) never
 * suggest again. Other Workouts are unaffected.
 */
export interface FinishSuggestionController {
  dismiss: (workoutId: string) => void;
  /** Workouts to suggest finishing now; a new set on every change. */
  getSuggestedWorkoutIds: () => ReadonlySet<string>;
  reportSetTracked: (event: SetTrackedEvent) => Promise<void>;
  subscribe: (listener: () => void) => () => void;
  watch: (workoutId: string) => () => void;
}

interface PendingCheck {
  dirty: boolean;
  /** Watch generation of the Workout when the latest save was reported. */
  generation: number;
  promise: Promise<void>;
  sets: Map<string, PersistedSet>;
}

const hasReps = (reps: number | null | undefined): reps is number =>
  reps !== null && reps !== undefined;

/**
 * Overlays the saved sets on the loaded Workout, so a read that raced the
 * write cannot hide the save. Only replaces sets the Workout already has:
 * a missing set may have been deleted since.
 */
const reconcile = (
  workout: ReconcilableWorkout,
  savedSets: Map<string, PersistedSet>
): ReconcilableWorkout => ({
  ...workout,
  exercises: workout.exercises.map((exercise) => ({
    ...exercise,
    sets: exercise.sets.map((set) => {
      const saved = savedSets.get(set.id);

      return saved && hasReps(saved.reps_completed)
        ? { ...set, ...saved }
        : set;
    }),
  })),
});

export const createFinishSuggestionController = ({
  loadWorkout,
  onError,
  suggestedWorkoutStore,
}: FinishSuggestionControllerOptions): FinishSuggestionController => {
  const listeners = new Set<() => void>();
  const suggestedWorkouts = suggestedWorkoutStore ?? new Set<string>();
  const pendingChecks = new Map<string, PendingCheck>();
  const watchers = new Map<string, number>();
  // Bumped each time a Workout goes from unwatched to watched, so a save made
  // before its screens were closed never suggests on a reopened one.
  const watchGenerations = new Map<string, number>();
  let suggestedWorkoutIds: ReadonlySet<string> = new Set();

  const generationOf = (workoutId: string) =>
    watchGenerations.get(workoutId) ?? 0;

  const setSuggested = (workoutId: string, suggested: boolean) => {
    if (suggestedWorkoutIds.has(workoutId) === suggested) {
      return;
    }

    const next = new Set(suggestedWorkoutIds);

    if (suggested) {
      next.add(workoutId);
    } else {
      next.delete(workoutId);
    }

    suggestedWorkoutIds = next;

    for (const listener of listeners) {
      listener();
    }
  };

  // Saves arriving while a check runs are coalesced into one follow-up check,
  // so quick repeated saves never overlap reads and suggest at most once.
  const check = async (
    workoutId: string,
    pending: PendingCheck
  ): Promise<void> => {
    // Stop synchronously, so a save reported from now on starts a new check
    // instead of joining one that is about to end.
    if (!pending.dirty || suggestedWorkouts.has(workoutId)) {
      pendingChecks.delete(workoutId);

      return;
    }

    pending.dirty = false;

    try {
      const workout = reconcile(await loadWorkout(workoutId), pending.sets);

      if (
        isWorkoutFullyTracked(workout) &&
        watchers.has(workoutId) &&
        generationOf(workoutId) === pending.generation &&
        !suggestedWorkouts.has(workoutId)
      ) {
        suggestedWorkouts.add(workoutId);
        setSuggested(workoutId, true);
      }
    } catch (error) {
      // A save that arrived during the failed read still gets its own check.
      onError?.(
        error instanceof Error
          ? error
          : new Error("Failed to load Workout", { cause: error })
      );
    }

    await check(workoutId, pending);
  };

  const reportSetTracked = async ({
    previousRepsCompleted,
    workoutId,
    set,
  }: SetTrackedEvent): Promise<void> => {
    const isNewlyTracked =
      !hasReps(previousRepsCompleted) && hasReps(set.reps_completed);

    if (!isNewlyTracked || suggestedWorkouts.has(workoutId)) {
      return;
    }

    const existing = pendingChecks.get(workoutId);

    if (existing) {
      existing.sets.set(set.id, set);
      existing.dirty = true;
      existing.generation = generationOf(workoutId);

      await existing.promise;

      return;
    }

    const pending: PendingCheck = {
      dirty: true,
      generation: generationOf(workoutId),
      promise: Promise.resolve(),
      sets: new Map([[set.id, set]]),
    };

    pendingChecks.set(workoutId, pending);
    pending.promise = check(workoutId, pending);

    await pending.promise;
  };

  const dismiss = (workoutId: string) => {
    setSuggested(workoutId, false);
  };

  const watch = (workoutId: string) => {
    const count = watchers.get(workoutId) ?? 0;

    if (count === 0) {
      watchGenerations.set(workoutId, generationOf(workoutId) + 1);
    }

    watchers.set(workoutId, count + 1);
    let watching = true;

    return () => {
      if (!watching) {
        return;
      }

      watching = false;
      const remaining = (watchers.get(workoutId) ?? 1) - 1;

      if (remaining > 0) {
        watchers.set(workoutId, remaining);

        return;
      }

      watchers.delete(workoutId);
      dismiss(workoutId);
    };
  };

  return {
    dismiss,
    getSuggestedWorkoutIds: () => suggestedWorkoutIds,
    reportSetTracked,
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    watch,
  };
};
