import { ApiError } from "@fitme/api-client";
import type { components } from "@fitme/api-client";
import type {
  InvalidateQueryFilters,
  MutationFilters,
  QueryClient,
} from "@tanstack/react-query";
import { createMutation, createQuery } from "react-query-kit";

import type { PlanUpdateAnswer } from "~/lib/plan-changes";
import { publicApi } from "~/lib/public-api";
import {
  isStillWriteStarter,
  rememberWriteStarter,
  seedWriteAnswer,
} from "~/lib/write-answers";
import type { SeedResult, WriteStarter } from "~/lib/write-answers";

/**
 * A Workout in full, as `GET /v1/workouts/{id}` answers it:
 * its `plan` and `routine` (`null` once gone), its Exercises and their sets
 * in order (each with `logged_at`), and the `weight_unit` its weights are in.
 * Its Routine is under `routine` (ADR 0029).
 */
export type Workout = components["schemas"]["Workout"];

/**
 * One Exercise of a `Workout`, by Exercise slug, with its sets and its
 * Previous sets (`GLOSSARY.md`).
 */
export type WorkoutExercise = Workout["exercises"][number];

/**
 * What the User did in the set with this `number` the last time they logged
 * the Exercise (`GLOSSARY.md`, ADR 0025), in the Workout's unit.
 */
export type PreviousSet = components["schemas"]["PreviousSet"];

/** One set of a `WorkoutExercise`, weights in the Workout's unit. */
export type WorkoutSet = components["schemas"]["WorkoutSet"];

/** Every query reading a Workout, each under its id. */
export const WORKOUT_QUERY_KEY = ["workout"];

/**
 * How long a Workout read (or a write's answer) is shown without
 * reading it again when another screen of it mounts: the Workout screen
 * opening after Start, the Exercise screen and the Summary all show the
 * answer they're handed. Every edit re-reads it whatever its age.
 */
export const WORKOUT_STALE_TIME_MS = 30_000;

export interface GetWorkoutVariables {
  workoutId: string;
}

/**
 * The User's Workout through `GET /v1/workouts/{id}`. A
 * missing or another User's one is the API's 404; like any other failure it
 * rejects with an `ApiError`.
 */
export const fetchWorkout = async (workoutId: string): Promise<Workout> => {
  const { data } = await publicApi().GET("/v1/workouts/{id}", {
    params: { path: { id: workoutId } },
  });

  if (!data) {
    throw new ApiError("Public API answered without a Workout");
  }

  return data.data;
};

export const useWorkoutQuery = createQuery<Workout, GetWorkoutVariables>({
  fetcher: ({ workoutId }: GetWorkoutVariables) => fetchWorkout(workoutId),
  queryKey: WORKOUT_QUERY_KEY,
  // A 429 is the User's to wait out; the screens offer Try again.
  retry: false,
  staleTime: WORKOUT_STALE_TIME_MS,
});

/**
 * Shows a write's answer (Start's, Finish's) as the Workout's read,
 * so its screens open with no re-read, then invalidates `alsoInvalidate`,
 * through `seedWriteAnswer`: only while `starter`, the User who started the
 * write, is still signed in (`signed-out` otherwise, nothing touched), and
 * only over what the read showed when the write started (`superseded`
 * otherwise: it's read again instead).
 */
export const seedWorkout = (
  client: QueryClient,
  starter: WriteStarter | undefined,
  workout: Workout,
  alsoInvalidate: InvalidateQueryFilters[] = []
): Promise<SeedResult> =>
  seedWriteAnswer(client, starter, {
    alsoInvalidate,
    answer: workout,
    queryKey: useWorkoutQuery.getKey({ workoutId: workout.id }),
  });

export interface CreateWorkoutVariables {
  routineId: string;
}

/**
 * The Workout a start answered, and whether it's a new one (201)
 * rather than the Routine's open one resumed (200).
 */
export interface StartedWorkout {
  isNew: boolean;
  workout: Workout;
}

/**
 * Starts a Workout of the Routine through `POST /v1/workouts`, or resumes
 * the one already open for it (the API answers 200 instead of 201,
 * told apart by `isNew`), and answers the Workout in full; `useStartWorkout`
 * shows it as the Workout's read, for the User who started it (its own
 * `onMutate` remembers them, so a caller passes none). Rejects with an
 * `ApiError`.
 */
export const useCreateWorkoutMutation = createMutation<
  StartedWorkout,
  CreateWorkoutVariables,
  Error,
  WriteStarter
>({
  mutationFn: async ({
    routineId,
  }: CreateWorkoutVariables): Promise<StartedWorkout> => {
    const { data, response } = await publicApi().POST("/v1/workouts", {
      body: { routine_id: routineId },
    });

    if (!data) {
      throw new ApiError("Public API answered without a Workout");
    }

    return { isNew: response.status === 201, workout: data.data };
  },
  // Which Workout it answers isn't known yet: every Workout read
  // shown now is remembered, so a resumed one seeds only over what it showed.
  onMutate: (_variables, { client }) =>
    rememberWriteStarter(
      client,
      client
        .getQueryCache()
        .findAll({ queryKey: WORKOUT_QUERY_KEY })
        .map(({ queryKey }) => queryKey)
    ),
});

/**
 * A Workout as `GET /v1/workouts` summarises it, its Routine
 * under `routine`, like `Workout`.
 */
type WorkoutSummary = components["schemas"]["WorkoutSummary"];

/**
 * The User's one open Workout (ADR 0013), as `GET
 * /v1/workouts` summarises it: its `started_at`, and its `plan` and
 * `routine` (`null` once that Routine is gone).
 */
export type OpenWorkout = WorkoutSummary;

export const OPEN_WORKOUT_QUERY_KEY = ["open-workout"];

/** How often an open Workout is read again while it blocks Start. */
export const OPEN_WORKOUT_POLL_MS = 30_000;

/**
 * Polls while a Workout is open: one finished or deleted elsewhere
 * (MCP, another device) would otherwise block Start until the screen
 * remounts. With none open there's nothing to poll for: a Workout opened
 * elsewhere meanwhile comes back as Start's 409, which re-reads it.
 */
export const openWorkoutRefetchInterval = (
  openWorkout: OpenWorkout | null | undefined
): number | false => (openWorkout ? OPEN_WORKOUT_POLL_MS : false);

/**
 * The User's open Workout, or `null` with none, read through `GET
 * /v1/workouts?status=in_progress&limit=1`: a User has at most one
 * (ADR 0013), so the first is the only one. It is the app's one answer to
 * "is this Routine's Workout open?" (the Workout tab's carousel, the Plan
 * screen's cards, the Routine screen's Start and History's empty card), and
 * it blocks starting any other Routine. Rejects with an `ApiError`.
 */
export const fetchOpenWorkout = async (): Promise<OpenWorkout | null> => {
  const { data } = await publicApi().GET("/v1/workouts", {
    params: { query: { limit: 1, status: "in_progress" } },
  });

  if (!data) {
    throw new ApiError("Public API answered without Workouts");
  }

  return data.data[0] ?? null;
};

export const useOpenWorkoutQuery = createQuery<OpenWorkout | null>({
  fetcher: fetchOpenWorkout,
  queryKey: OPEN_WORKOUT_QUERY_KEY,
  refetchInterval: (query) => openWorkoutRefetchInterval(query.state.data),
});

/**
 * The Routine's own open Workout, or `null` while it has none: from
 * `useOpenWorkoutQuery`, so every screen asking agrees. A failed
 * refresh keeps the last answer. With no answer yet (loading, or the read
 * failed) it's `null` too, which the Workout tab's cards and the Plan
 * screen's Routine cards may show as Start or the Routine screen: Start asks
 * the API, which resumes the Routine's own open Workout (200) or refuses
 * another's (409, which re-reads it and says "Finish or discard <Routine>
 * first"). The Routine screen and History's empty card don't guess: they wait
 * for the read, and show their load error when it fails.
 */
export const useOwnOpenWorkout = (routineId: string): OpenWorkout | null => {
  const { data: openWorkout } = useOpenWorkoutQuery();

  return openWorkout && openWorkout.routine?.id === routineId
    ? openWorkout
    : null;
};

/**
 * The User's Lifetime totals, as `GET /v1/workouts/totals` answers
 * them: their qualifying Workouts' count, summed duration (seconds)
 * and volume, in `weight_unit`.
 */
export type LifetimeTotals = components["schemas"]["LifetimeTotalsResponse"];

export const LIFETIME_TOTALS_QUERY_KEY = ["lifetime-totals"];

/**
 * The User's Lifetime totals (`GET /v1/workouts/totals`), which
 * Profile shows. Never retried: a failure, a 429 included, shows "—" until
 * the next read. Rejects with an `ApiError`.
 */
export const useLifetimeTotalsQuery = createQuery<LifetimeTotals>({
  fetcher: async () => {
    const { data } = await publicApi().GET("/v1/workouts/totals");

    if (!data) {
      throw new ApiError("Public API answered without Lifetime totals");
    }

    return data;
  },
  queryKey: LIFETIME_TOTALS_QUERY_KEY,
  retry: false,
});

export interface FinishWorkoutVariables {
  workoutId: string;
}

export const FINISH_WORKOUT_MUTATION_KEY = ["finish-workout"];

/** The finished Workout, and whether it already was (a repeat). */
export interface FinishedWorkout {
  alreadyFinished: boolean;
  workout: Workout;
}

/**
 * Finishes a Workout through `POST /v1/workouts/{id}/finish`,
 * which moves its Routine to the end of the Plan's rotation, and answers the
 * finished Workout in full; `useFinishWorkout` shows it as the
 * Workout's read, for the User who started it (its own `onMutate` remembers
 * them, so a caller passes none). An already finished one (a retry, a double
 * tap) is a success, with `alreadyFinished`. Rejects with an `ApiError`.
 */
export const useFinishWorkoutMutation = createMutation<
  FinishedWorkout,
  FinishWorkoutVariables,
  Error,
  WriteStarter
>({
  mutationFn: async ({
    workoutId,
  }: FinishWorkoutVariables): Promise<FinishedWorkout> => {
    const { data } = await publicApi().POST("/v1/workouts/{id}/finish", {
      params: { path: { id: workoutId } },
    });

    if (!data) {
      throw new ApiError("Public API answered without a Workout");
    }

    return { alreadyFinished: data.already_finished, workout: data.data };
  },
  mutationKey: FINISH_WORKOUT_MUTATION_KEY,
  onMutate: ({ workoutId }, { client }) =>
    rememberWriteStarter(client, [useWorkoutQuery.getKey({ workoutId })]),
});

/** Where a discard was asked for, as `Workout Discarded` says it. */
export type DiscardSource = "finish_alert" | "menu";

export interface DiscardWorkoutVariables {
  workoutId: string;
  source: DiscardSource;
  /** The User who asked, who may have signed out since. */
  starter: WriteStarter;
}

/**
 * What became of a discard: `discarded` with the Workout as it was
 * read right before the DELETE, `gone` when it already had been (a retried
 * lost answer, or deleted elsewhere), `finished` when it was finished
 * elsewhere and nothing was deleted, or `signed-out` when the User who asked
 * no longer is signed in and nothing more was sent.
 */
export type DiscardResult =
  | { workout: Workout; status: "discarded" }
  | { workout: Workout; status: "finished" }
  | { status: "gone" }
  | { status: "signed-out" };

export const DISCARD_WORKOUT_MUTATION_KEY = ["discard-workout"];

/**
 * Discards an open Workout: reads it again, then, only while it's
 * open, deletes it through `DELETE /v1/workouts/{id}`, which deletes
 * a finished one too. Rejects with an `ApiError`.
 */
export const useDiscardWorkoutMutation = createMutation<
  DiscardResult,
  DiscardWorkoutVariables
>({
  mutationFn: async ({
    workoutId,
    starter,
  }: DiscardWorkoutVariables): Promise<DiscardResult> => {
    let workout: Workout;

    try {
      // Never the cache, which may predate a finish on another device.
      workout = await fetchWorkout(workoutId);
    } catch (error) {
      if (error instanceof ApiError && error.code === "not_found") {
        return { status: "gone" };
      }

      throw error;
    }

    if (!isStillWriteStarter(starter)) {
      return { status: "signed-out" };
    }

    if (workout.finished_at) {
      return { workout, status: "finished" };
    }

    await publicApi().DELETE("/v1/workouts/{id}", {
      params: { path: { id: workoutId } },
    });

    return { workout, status: "discarded" };
  },
  mutationKey: DISCARD_WORKOUT_MUTATION_KEY,
});

/** The pending finish of a Workout, or its pending discard. */
const pendingFilters = (
  mutationKey: string[],
  workoutId: string
): MutationFilters => ({
  mutationKey,
  // SAFETY: Both mutation keys select mutations whose variables carry the Workout's id.
  predicate: (mutation) =>
    (mutation.state.variables as { workoutId: string } | undefined)
      ?.workoutId === workoutId,
  status: "pending",
});

export const finishingFilters = (workoutId: string): MutationFilters =>
  pendingFilters(FINISH_WORKOUT_MUTATION_KEY, workoutId);

export const discardingFilters = (workoutId: string): MutationFilters =>
  pendingFilters(DISCARD_WORKOUT_MUTATION_KEY, workoutId);

const planUpdateOf = (
  answer: { data: PlanUpdateAnswer } | undefined
): PlanUpdateAnswer => {
  if (!answer) {
    throw new ApiError("Public API answered without a Plan Update");
  }

  return answer.data;
};

/**
 * The Plan Update of a finished Workout (`GET
 * /v1/workouts/{id}/plan-update`) as the API answers it: the
 * Exercise changes it made to its Routine, Exercises as slugs and weights in
 * `weight_unit`, without writing anything (`exerciseChangesOf` reads it).
 * Rejects with an `ApiError`.
 */
export const fetchPlanUpdate = async (
  workoutId: string
): Promise<PlanUpdateAnswer> => {
  const { data } = await publicApi().GET("/v1/workouts/{id}/plan-update", {
    params: { path: { id: workoutId } },
  });

  return planUpdateOf(data);
};

export interface ApplyPlanUpdateVariables {
  workoutId: string;
}

/**
 * Applies the Plan Update in one transaction (`POST
 * /v1/workouts/{id}/plan-update`) and answers what it applied. Once
 * applied there are no changes, so a retried apply never writes twice.
 * Rejects with an `ApiError`.
 */
export const useApplyPlanUpdateMutation = createMutation<
  PlanUpdateAnswer,
  ApplyPlanUpdateVariables
>({
  mutationFn: async ({ workoutId }: ApplyPlanUpdateVariables) => {
    const { data } = await publicApi().POST("/v1/workouts/{id}/plan-update", {
      params: { path: { id: workoutId } },
    });

    return planUpdateOf(data);
  },
});

/** A finished Workout as History lists it, from the Public API. */
export type WorkoutHistoryEntry = WorkoutSummary;

/** Every finished Workout of the User, and the unit their volumes are in. */
export interface WorkoutHistory {
  workouts: WorkoutHistoryEntry[];
  weightUnit: components["schemas"]["WeightUnit"];
}

/** The Public API's largest page of Workouts. */
const HISTORY_PAGE_SIZE = 50;

/** Reads of every page tried before keeping one that changed while it was read. */
const HISTORY_READ_ATTEMPTS = 3;

/** One read of every page, and whether nothing changed while it was read. */
const readHistoryPages = async (): Promise<
  WorkoutHistory & { consistent: boolean }
> => {
  const workouts = new Map<string, WorkoutHistoryEntry>();
  let weightUnit: WorkoutHistory["weightUnit"] | null = null;
  let consistent = true;
  let total: number | null = null;

  const readPage = async (offset: number): Promise<void> => {
    const { data } = await publicApi().GET("/v1/workouts", {
      params: {
        query: { limit: HISTORY_PAGE_SIZE, offset, status: "finished" },
      },
    });

    if (!data) {
      throw new ApiError("Public API answered without Workouts");
    }

    // Another unit or total: the measurement system changed, or a Workout
    // was finished or deleted (shifting the rest by one), between two pages.
    consistent &&=
      (weightUnit === null || data.weight_unit === weightUnit) &&
      (total === null || data.total === total);
    weightUnit = data.weight_unit;
    ({ total } = data);

    for (const workout of data.data) {
      workouts.set(workout.id, workout);
    }

    if (!data.hasMore || data.data.length === 0) {
      return;
    }

    await readPage(offset + data.data.length);
  };

  await readPage(0);

  return {
    consistent: consistent && workouts.size === total,
    workouts: [...workouts.values()].toSorted(
      (a, b) =>
        new Date(b.started_at).getTime() - new Date(a.started_at).getTime()
    ),
    weightUnit: weightUnit ?? "kg",
  };
};

/**
 * Every finished Workout, newest start first, read through
 * `GET /v1/workouts` page after page until none follow: month counts
 * and monthly totals need all of them, so no page size may cut them short.
 * A read that changed while it ran (a Workout finished or deleted between
 * two pages, or the measurement system changed) is read again, up to
 * `HISTORY_READ_ATTEMPTS` times, then kept. Rejects with an `ApiError`.
 */
export const fetchWorkoutHistory = async (): Promise<WorkoutHistory> => {
  const readAttempt = async (attempt: number): Promise<WorkoutHistory> => {
    const { consistent, ...history } = await readHistoryPages();

    if (consistent || attempt === HISTORY_READ_ATTEMPTS) {
      return history;
    }

    return await readAttempt(attempt + 1);
  };

  return await readAttempt(1);
};

/** History's read: every finished Workout. */
export const WORKOUT_HISTORY_QUERY_KEY = ["workouts-history"];

export const useWorkoutHistoryQuery = createQuery<WorkoutHistory>({
  fetcher: fetchWorkoutHistory,
  queryKey: WORKOUT_HISTORY_QUERY_KEY,
});
