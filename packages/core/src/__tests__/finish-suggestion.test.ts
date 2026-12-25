/// <reference lib="es2024.promise" />

import { describe, expect, it, vi } from "vitest";

import { createFinishSuggestionController } from "../finish-suggestion";
import type {
  FinishSuggestionControllerOptions,
  ReconcilableWorkout,
  SetTrackedEvent,
} from "../finish-suggestion";

const WORKOUT_ID = "workout-1";

type Reps = number | null;

/** Builds a Workout from per-exercise reps; set ids are `s<exercise>-<set>`. */
const workout = (
  exercises: Reps[][],
  finished_at: string | null = null
): ReconcilableWorkout => ({
  exercises: exercises.map((sets, exerciseIndex) => ({
    sets: sets.map((reps_completed, setIndex) => ({
      id: `s${exerciseIndex}-${setIndex}`,
      reps_completed,
    })),
  })),
  finished_at,
});

const tracked = (
  setId: string,
  overrides: Partial<SetTrackedEvent> = {}
): SetTrackedEvent => ({
  previousRepsCompleted: null,
  workoutId: WORKOUT_ID,
  set: { id: setId, reps_completed: 10 },
  ...overrides,
});

const resolvedWorkout = (value: ReconcilableWorkout) =>
  vi
    .fn<FinishSuggestionControllerOptions["loadWorkout"]>()
    .mockResolvedValue(value);

const loadTrackedWorkout = resolvedWorkout(workout([[10], [12]]));

const setup = (
  loadWorkout: (workoutId: string) => Promise<ReconcilableWorkout>
) => {
  const load = vi.fn<typeof loadWorkout>(loadWorkout);

  const onError =
    vi.fn<NonNullable<FinishSuggestionControllerOptions["onError"]>>();

  const controller = createFinishSuggestionController({
    loadWorkout: load,
    onError,
  });

  const listener = vi.fn<() => void>();
  controller.subscribe(listener);
  // A mounted screen of each Workout.
  const unwatch = controller.watch(WORKOUT_ID);
  controller.watch("workout-2");

  return { controller, listener, load, onError, unwatch };
};

describe("finish suggestion controller", () => {
  it("suggests when tracking the last untracked set completes the Workout", async () => {
    const { controller, listener } = setup(
      resolvedWorkout(workout([[10, 8], [12]]))
    );

    await controller.reportSetTracked(tracked("s1-0"));

    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([
      WORKOUT_ID,
    ]);
    expect(listener).toHaveBeenCalledOnce();
  });

  it("does not suggest while other sets are still untracked", async () => {
    const { controller } = setup(resolvedWorkout(workout([[10, null], [12]])));

    await controller.reportSetTracked(tracked("s1-0"));

    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([]);
  });

  it("counts zero reps as tracked", async () => {
    const { controller } = setup(resolvedWorkout(workout([[0], [0]])));

    await controller.reportSetTracked(
      tracked("s1-0", { set: { id: "s1-0", reps_completed: 0 } })
    );

    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([
      WORKOUT_ID,
    ]);
  });

  it("suggests when the last set is tracked out of exercise order", async () => {
    const { controller } = setup(resolvedWorkout(workout([[10], [12], [8]])));

    // The first exercise is the last one completed.
    await controller.reportSetTracked(tracked("s0-0"));

    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([
      WORKOUT_ID,
    ]);
  });

  it("reconciles a read that raced the save with the saved set", async () => {
    // The server read still shows the just-saved set as untracked.
    const { controller } = setup(resolvedWorkout(workout([[10], [null]])));

    await controller.reportSetTracked(tracked("s1-0"));

    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([
      WORKOUT_ID,
    ]);
  });

  it("does not resurrect a saved set that is gone from the Workout", async () => {
    // The saved set was deleted; another set is still untracked.
    const { controller } = setup(resolvedWorkout(workout([[10], [null]])));

    await controller.reportSetTracked(tracked("deleted"));

    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([]);
  });

  it("ignores edits of already tracked sets", async () => {
    const { controller, load } = setup(resolvedWorkout(workout([[10], [12]])));

    await controller.reportSetTracked(
      tracked("s1-0", { previousRepsCompleted: 8 })
    );
    await controller.reportSetTracked(
      tracked("s1-0", { previousRepsCompleted: 0 })
    );

    expect(load).not.toHaveBeenCalled();
    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([]);
  });

  it("ignores saves that leave the set untracked", async () => {
    const { controller, load } = setup(resolvedWorkout(workout([[10]])));

    await controller.reportSetTracked(
      tracked("s0-0", { set: { id: "s0-0", reps_completed: null } })
    );

    expect(load).not.toHaveBeenCalled();
  });

  it("treats a newly created set as previously untracked", async () => {
    // An exercise added without sets gets its first set created and tracked.
    const { controller } = setup(resolvedWorkout(workout([[10], [12]])));

    await controller.reportSetTracked(
      tracked("s1-0", { previousRepsCompleted: undefined })
    );

    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([
      WORKOUT_ID,
    ]);
  });

  it("does not suggest for a finished Workout", async () => {
    const { controller } = setup(
      resolvedWorkout(workout([[10], [12]], "2026-10-08T10:00:00Z"))
    );

    await controller.reportSetTracked(tracked("s1-0"));

    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([]);
  });

  it("does not suggest when the Workout cannot be loaded, and recovers on the next save", async () => {
    const error = new Error("network");

    const { controller, load, onError } = setup(
      vi
        .fn<FinishSuggestionControllerOptions["loadWorkout"]>()
        .mockRejectedValue(error)
    );

    await controller.reportSetTracked(tracked("s1-0"));

    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([]);
    expect(onError).toHaveBeenCalledWith(error);

    load.mockResolvedValue(workout([[10], [12]]));
    await controller.reportSetTracked(tracked("s1-0"));

    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([
      WORKOUT_ID,
    ]);
  });

  it("coalesces quick repeated saves into a single suggestion", async () => {
    const first = Promise.withResolvers<ReconcilableWorkout>();

    const { controller, listener, load } = setup(
      async () => await first.promise
    );

    const saves = [
      controller.reportSetTracked(tracked("s1-0")),
      controller.reportSetTracked(tracked("s1-0")),
      controller.reportSetTracked(tracked("s1-0")),
    ];

    load.mockResolvedValue(workout([[10], [12]]));
    first.resolve(workout([[10], [12]]));
    await Promise.all(saves);

    // The first load suggests; the queued re-check is skipped.
    expect(load).toHaveBeenCalledOnce();
    expect(listener).toHaveBeenCalledOnce();
    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([
      WORKOUT_ID,
    ]);
  });

  it("re-checks with fresh data when a save lands during a check", async () => {
    const first = Promise.withResolvers<ReconcilableWorkout>();
    const { controller, load } = setup(async () => await first.promise);

    const firstSave = controller.reportSetTracked(tracked("s0-0"));
    const secondSave = controller.reportSetTracked(tracked("s1-0"));
    load.mockResolvedValue(workout([[10], [12]]));
    // The first read predates the second save.
    first.resolve(workout([[10], [null], [null]]));
    await Promise.all([firstSave, secondSave]);

    expect(load).toHaveBeenCalledTimes(2);
    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([
      WORKOUT_ID,
    ]);
  });

  it("checks a save that lands just as the previous check ends", async () => {
    const { controller, load } = setup(
      resolvedWorkout(workout([[10], [null]]))
    );

    const firstSave = controller.reportSetTracked(tracked("s0-0"));
    load.mockResolvedValue(workout([[10], [12]]));
    // Let the first check read and decide to stop, but not settle.
    await Promise.resolve();
    await Promise.resolve();
    const secondSave = controller.reportSetTracked(tracked("s1-0"));
    await Promise.all([firstSave, secondSave]);

    expect(load).toHaveBeenCalledTimes(2);
    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([
      WORKOUT_ID,
    ]);
  });

  it("re-checks a save that arrived while a failing read was in flight", async () => {
    const first = Promise.withResolvers<ReconcilableWorkout>();

    const { controller, load, onError } = setup(
      async () => await first.promise
    );

    const firstSave = controller.reportSetTracked(tracked("s0-0"));
    const secondSave = controller.reportSetTracked(tracked("s1-0"));
    load.mockResolvedValue(workout([[10], [12]]));
    first.reject(new Error("network"));
    await Promise.all([firstSave, secondSave]);

    expect(onError).toHaveBeenCalledOnce();
    expect(load).toHaveBeenCalledTimes(2);
    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([
      WORKOUT_ID,
    ]);
  });

  it("keeps suppression in the given store across controllers", async () => {
    const store = new Set<string>();

    const first = createFinishSuggestionController({
      loadWorkout: loadTrackedWorkout,
      suggestedWorkoutStore: store,
    });

    first.watch(WORKOUT_ID);

    await first.reportSetTracked(tracked("s1-0"));
    expect(store.has(WORKOUT_ID)).toBeTruthy();

    // e.g. after an app restart
    const second = createFinishSuggestionController({
      loadWorkout: loadTrackedWorkout,
      suggestedWorkoutStore: store,
    });

    second.watch(WORKOUT_ID);
    await second.reportSetTracked(tracked("s1-0"));

    expect([...second.getSuggestedWorkoutIds()]).toStrictEqual([]);
  });

  it("suggests only once per Workout, even after exercises are added", async () => {
    const { controller, listener, load } = setup(
      resolvedWorkout(workout([[10], [12]]))
    );

    await controller.reportSetTracked(tracked("s1-0"));
    controller.dismiss(WORKOUT_ID);

    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([]);

    // A new exercise is added and fully tracked after the dismissal.
    load.mockResolvedValue(workout([[10], [12], [8]]));
    await controller.reportSetTracked(tracked("s2-0"));

    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([]);
    expect(load).toHaveBeenCalledOnce();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("does not suggest again while the suggestion is shown", async () => {
    const { controller, listener } = setup(
      resolvedWorkout(workout([[10], [12]]))
    );

    await controller.reportSetTracked(tracked("s1-0"));
    await controller.reportSetTracked(tracked("s0-0"));

    expect(listener).toHaveBeenCalledOnce();
    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([
      WORKOUT_ID,
    ]);
  });

  it("suggests again for a different Workout", async () => {
    const { controller } = setup(resolvedWorkout(workout([[10], [12]])));

    await controller.reportSetTracked(tracked("s1-0"));
    controller.dismiss(WORKOUT_ID);
    await controller.reportSetTracked(
      tracked("s1-0", { workoutId: "workout-2" })
    );

    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([
      "workout-2",
    ]);
  });

  it("ignores dismissals of a Workout that is not suggested", async () => {
    const { controller, listener } = setup(
      resolvedWorkout(workout([[10], [12]]))
    );

    await controller.reportSetTracked(tracked("s1-0"));
    controller.dismiss("workout-2");

    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([
      WORKOUT_ID,
    ]);
    expect(listener).toHaveBeenCalledOnce();
  });

  it("does not suggest when the Workout's screens are gone before the check ends", async () => {
    const read = Promise.withResolvers<ReconcilableWorkout>();
    const { controller, load, unwatch } = setup(async () => await read.promise);

    const save = controller.reportSetTracked(tracked("s1-0"));
    unwatch();
    read.resolve(workout([[10], [12]]));
    await save;

    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([]);

    // Reopening the screen does not bring it back; a later save can suggest.
    controller.watch(WORKOUT_ID);
    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([]);
    load.mockResolvedValue(workout([[10], [12]]));
    await controller.reportSetTracked(tracked("s0-0"));
    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([
      WORKOUT_ID,
    ]);
  });

  it("clears the suggestion once the last screen of the Workout is gone", async () => {
    const { controller, unwatch } = setup(
      resolvedWorkout(workout([[10], [12]]))
    );

    const unwatchSecond = controller.watch(WORKOUT_ID);

    await controller.reportSetTracked(tracked("s1-0"));
    unwatchSecond();

    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([
      WORKOUT_ID,
    ]);

    unwatch();
    unwatch();

    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([]);

    // Suppressed for good once shown.
    controller.watch(WORKOUT_ID);
    await controller.reportSetTracked(tracked("s0-0"));
    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([]);
  });

  it("does not suggest on a screen reopened while a check was in flight", async () => {
    const read = Promise.withResolvers<ReconcilableWorkout>();
    const { controller, unwatch } = setup(async () => await read.promise);

    const save = controller.reportSetTracked(tracked("s1-0"));
    unwatch();
    controller.watch(WORKOUT_ID);
    read.resolve(workout([[10], [12]]));
    await save;

    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([]);
  });

  it("does not suggest from a save reported while no screen was open", async () => {
    const read = Promise.withResolvers<ReconcilableWorkout>();
    const { controller, unwatch } = setup(async () => await read.promise);

    unwatch();
    const save = controller.reportSetTracked(tracked("s1-0"));
    controller.watch(WORKOUT_ID);
    read.resolve(workout([[10], [12]]));
    await save;

    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([]);
  });

  it("keeps the suggestions of Workouts completed at the same time", async () => {
    const { controller } = setup(resolvedWorkout(workout([[10], [12]])));

    await Promise.all([
      controller.reportSetTracked(tracked("s1-0")),
      controller.reportSetTracked(tracked("s1-0", { workoutId: "workout-2" })),
    ]);

    expect(controller.getSuggestedWorkoutIds()).toStrictEqual(
      new Set([WORKOUT_ID, "workout-2"])
    );

    controller.dismiss(WORKOUT_ID);

    expect([...controller.getSuggestedWorkoutIds()]).toStrictEqual([
      "workout-2",
    ]);
  });

  it("stops notifying unsubscribed listeners", async () => {
    const { controller } = setup(resolvedWorkout(workout([[10], [12]])));
    const listener = vi.fn<() => void>();
    const unsubscribe = controller.subscribe(listener);

    unsubscribe();
    await controller.reportSetTracked(tracked("s1-0"));

    expect(listener).not.toHaveBeenCalled();
  });
});
