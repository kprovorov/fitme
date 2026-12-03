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
 * A Workout Session in full, as `GET /v1/workout-sessions/{id}` answers it:
 * its `plan` and `routine` (`null` once gone), its Exercises and their sets
 * in order (each with `logged_at`), and the `weight_unit` its weights are in.
 * The app reads the Routine under `routine` only: the API's old name for it,
 * `workout`, is left out of the type, since the contract of ADR 0029 drops
 * it.
 */
export type WorkoutSession = Omit<
  components["schemas"]["WorkoutSession"],
  "workout"
>;

/**
 * One Exercise of a `WorkoutSession`, by Exercise slug, with its sets and its
 * Previous sets (`GLOSSARY.md`).
 */
export type WorkoutSessionExercise = WorkoutSession["exercises"][number];

/**
 * What the User did in the set with this `number` the last time they logged
 * the Exercise (`GLOSSARY.md`, ADR 0025), in the session's unit.
 */
export type PreviousSet = components["schemas"]["PreviousSet"];

/** One set of a `WorkoutSessionExercise`, weights in the session's unit. */
export type WorkoutSessionSet = components["schemas"]["WorkoutSessionSet"];

/** Every query reading a Workout Session, each under its id. */
export const WORKOUT_SESSION_QUERY_KEY = ["workout-session"];

/**
 * How long a Workout Session read (or a write's answer) is shown without
 * reading it again when another screen of it mounts: the session screen
 * opening after Start, the Exercise screen and the Summary all show the
 * answer they're handed. Every edit re-reads it whatever its age.
 */
export const WORKOUT_SESSION_STALE_TIME_MS = 30_000;

export interface GetWorkoutSessionVariables {
  sessionId: string;
}

/**
 * The User's Workout Session through `GET /v1/workout-sessions/{id}`. A
 * missing or another User's one is the API's 404; like any other failure it
 * rejects with an `ApiError`.
 */
export const fetchWorkoutSession = async (
  sessionId: string
): Promise<WorkoutSession> => {
  const { data } = await publicApi().GET("/v1/workout-sessions/{id}", {
    params: { path: { id: sessionId } },
  });

  if (!data) {
    throw new ApiError("Public API answered without a Workout Session");
  }

  return data.data;
};

export const useWorkoutSessionQuery = createQuery<
  WorkoutSession,
  GetWorkoutSessionVariables
>({
  fetcher: ({ sessionId }: GetWorkoutSessionVariables) =>
    fetchWorkoutSession(sessionId),
  queryKey: WORKOUT_SESSION_QUERY_KEY,
  // A 429 is the User's to wait out; the screens offer Try again.
  retry: false,
  staleTime: WORKOUT_SESSION_STALE_TIME_MS,
});

/**
 * Shows a write's answer (Start's, Finish's) as the Workout Session's read,
 * so its screens open with no re-read, then invalidates `alsoInvalidate`,
 * through `seedWriteAnswer`: only while `starter`, the User who started the
 * write, is still signed in (`signed-out` otherwise, nothing touched), and
 * only over what the read showed when the write started (`superseded`
 * otherwise: it's read again instead).
 */
export const seedWorkoutSession = (
  client: QueryClient,
  starter: WriteStarter | undefined,
  session: WorkoutSession,
  alsoInvalidate: InvalidateQueryFilters[] = []
): Promise<SeedResult> =>
  seedWriteAnswer(client, starter, {
    alsoInvalidate,
    answer: session,
    queryKey: useWorkoutSessionQuery.getKey({ sessionId: session.id }),
  });

export interface CreateWorkoutSessionVariables {
  routineId: string;
}

/**
 * The Workout Session a start answered, and whether it's a new one (201)
 * rather than the Routine's open one resumed (200).
 */
export interface StartedWorkoutSession {
  isNew: boolean;
  session: WorkoutSession;
}

/**
 * Starts a Workout through `POST /v1/workout-sessions`, or resumes the
 * Workout Session already open for it (the API answers 200 instead of 201,
 * told apart by `isNew`), and answers the session in full; `useStartWorkout`
 * shows it as the session's read, for the User who started it (its own
 * `onMutate` remembers them, so a caller passes none). Rejects with an
 * `ApiError`.
 */
export const useCreateWorkoutSessionMutation = createMutation<
  StartedWorkoutSession,
  CreateWorkoutSessionVariables,
  Error,
  WriteStarter
>({
  mutationFn: async ({
    routineId,
  }: CreateWorkoutSessionVariables): Promise<StartedWorkoutSession> => {
    const { data, response } = await publicApi().POST("/v1/workout-sessions", {
      body: { routine_id: routineId },
    });

    if (!data) {
      throw new ApiError("Public API answered without a Workout Session");
    }

    return { isNew: response.status === 201, session: data.data };
  },
  // Which session it answers isn't known yet: every Workout Session read
  // shown now is remembered, so a resumed one seeds only over what it showed.
  onMutate: (_variables, { client }) =>
    rememberWriteStarter(
      client,
      client
        .getQueryCache()
        .findAll({ queryKey: WORKOUT_SESSION_QUERY_KEY })
        .map(({ queryKey }) => queryKey)
    ),
});

/**
 * A Workout Session as `GET /v1/workout-sessions` summarises it, its Routine
 * under `routine` only, like `WorkoutSession`.
 */
type WorkoutSessionSummary = Omit<
  components["schemas"]["WorkoutSessionSummary"],
  "workout"
>;

/**
 * The User's one open Workout Session (ADR 0013), as `GET
 * /v1/workout-sessions` summarises it: its `started_at`, and its `plan` and
 * `routine` (`null` once that Routine is gone).
 */
export type OpenWorkoutSession = WorkoutSessionSummary;

export const OPEN_WORKOUT_SESSION_QUERY_KEY = ["open-workout-session"];

/** How often an open Workout Session is read again while it blocks Start. */
export const OPEN_WORKOUT_SESSION_POLL_MS = 30_000;

/**
 * Polls while a Workout Session is open: one finished or deleted elsewhere
 * (MCP, another device) would otherwise block Start until the screen
 * remounts. With none open there's nothing to poll for: a session opened
 * elsewhere meanwhile comes back as Start's 409, which re-reads it.
 */
export const openWorkoutSessionRefetchInterval = (
  openSession: OpenWorkoutSession | null | undefined
): number | false => (openSession ? OPEN_WORKOUT_SESSION_POLL_MS : false);

/**
 * The User's open Workout Session, or `null` with none, read through `GET
 * /v1/workout-sessions?status=in_progress&limit=1`: a User has at most one
 * (ADR 0013), so the first is the only one. It is the app's one answer to
 * "is this Routine's session open?" (the Workout tab's carousel, the Plan
 * screen's cards, the Routine screen's Start and History's empty card), and
 * it blocks starting any other Routine. Rejects with an `ApiError`.
 */
export const fetchOpenWorkoutSession =
  async (): Promise<OpenWorkoutSession | null> => {
    const { data } = await publicApi().GET("/v1/workout-sessions", {
      params: { query: { limit: 1, status: "in_progress" } },
    });

    if (!data) {
      throw new ApiError("Public API answered without Workout Sessions");
    }

    return data.data[0] ?? null;
  };

export const useOpenWorkoutSessionQuery =
  createQuery<OpenWorkoutSession | null>({
    fetcher: fetchOpenWorkoutSession,
    queryKey: OPEN_WORKOUT_SESSION_QUERY_KEY,
    refetchInterval: (query) =>
      openWorkoutSessionRefetchInterval(query.state.data),
  });

/**
 * The Routine's own open Workout Session, or `null` while it has none: from
 * `useOpenWorkoutSessionQuery`, so every screen asking agrees. A failed
 * refresh keeps the last answer. With no answer yet (loading, or the read
 * failed) it's `null` too, which the Workout tab's cards and the Plan
 * screen's Routine cards may show as Start or the Routine screen: Start asks
 * the API, which resumes the Routine's own open session (200) or refuses
 * another's (409, which re-reads it and says "Finish or discard <Workout>
 * first"). The Routine screen and History's empty card don't guess: they wait
 * for the read, and show their load error when it fails.
 */
export const useOwnOpenWorkoutSession = (
  routineId: string
): OpenWorkoutSession | null => {
  const { data: openSession } = useOpenWorkoutSessionQuery();

  return openSession && openSession.routine?.id === routineId
    ? openSession
    : null;
};

/**
 * The User's Lifetime totals, as `GET /v1/workout-sessions/totals` answers
 * them: their qualifying Workout Sessions' count, summed duration (seconds)
 * and volume, in `weight_unit`.
 */
export type LifetimeTotals = components["schemas"]["LifetimeTotalsResponse"];

export const LIFETIME_TOTALS_QUERY_KEY = ["lifetime-totals"];

/**
 * The User's Lifetime totals (`GET /v1/workout-sessions/totals`), which
 * Profile shows. Never retried: a failure, a 429 included, shows "—" until
 * the next read. Rejects with an `ApiError`.
 */
export const useLifetimeTotalsQuery = createQuery<LifetimeTotals>({
  fetcher: async () => {
    const { data } = await publicApi().GET("/v1/workout-sessions/totals");

    if (!data) {
      throw new ApiError("Public API answered without Lifetime totals");
    }

    return data;
  },
  queryKey: LIFETIME_TOTALS_QUERY_KEY,
  retry: false,
});

export interface FinishWorkoutSessionVariables {
  sessionId: string;
}

export const FINISH_WORKOUT_SESSION_MUTATION_KEY = ["finish-workout-session"];

/** The finished Workout Session, and whether it already was (a repeat). */
export interface FinishedWorkoutSession {
  alreadyFinished: boolean;
  session: WorkoutSession;
}

/**
 * Finishes a Workout Session through `POST /v1/workout-sessions/{id}/finish`,
 * which moves its Routine to the end of the Plan's rotation, and answers the
 * finished session in full; `useFinishWorkoutSession` shows it as the
 * session's read, for the User who started it (its own `onMutate` remembers
 * them, so a caller passes none). An already finished one (a retry, a double
 * tap) is a success, with `alreadyFinished`. Rejects with an `ApiError`.
 */
export const useFinishWorkoutSessionMutation = createMutation<
  FinishedWorkoutSession,
  FinishWorkoutSessionVariables,
  Error,
  WriteStarter
>({
  mutationFn: async ({
    sessionId,
  }: FinishWorkoutSessionVariables): Promise<FinishedWorkoutSession> => {
    const { data } = await publicApi().POST(
      "/v1/workout-sessions/{id}/finish",
      { params: { path: { id: sessionId } } }
    );

    if (!data) {
      throw new ApiError("Public API answered without a Workout Session");
    }

    return { alreadyFinished: data.already_finished, session: data.data };
  },
  mutationKey: FINISH_WORKOUT_SESSION_MUTATION_KEY,
  onMutate: ({ sessionId }, { client }) =>
    rememberWriteStarter(client, [
      useWorkoutSessionQuery.getKey({ sessionId }),
    ]),
});

/** Where a discard was asked for, as `Workout Discarded` says it. */
export type DiscardSource = "finish_alert" | "menu";

export interface DiscardWorkoutSessionVariables {
  sessionId: string;
  source: DiscardSource;
  /** The User who asked, who may have signed out since. */
  starter: WriteStarter;
}

/**
 * What became of a discard: `discarded` with the Workout Session as it was
 * read right before the DELETE, `gone` when it already had been (a retried
 * lost answer, or deleted elsewhere), `finished` when it was finished
 * elsewhere and nothing was deleted, or `signed-out` when the User who asked
 * no longer is signed in and nothing more was sent.
 */
export type DiscardResult =
  | { session: WorkoutSession; status: "discarded" }
  | { session: WorkoutSession; status: "finished" }
  | { status: "gone" }
  | { status: "signed-out" };

export const DISCARD_WORKOUT_SESSION_MUTATION_KEY = ["discard-workout-session"];

/**
 * Discards an open Workout Session: reads it again, then, only while it's
 * open, deletes it through `DELETE /v1/workout-sessions/{id}`, which deletes
 * a finished one too. Rejects with an `ApiError`.
 */
export const useDiscardWorkoutSessionMutation = createMutation<
  DiscardResult,
  DiscardWorkoutSessionVariables
>({
  mutationFn: async ({
    sessionId,
    starter,
  }: DiscardWorkoutSessionVariables): Promise<DiscardResult> => {
    let session: WorkoutSession;

    try {
      // Never the cache, which may predate a finish on another device.
      session = await fetchWorkoutSession(sessionId);
    } catch (error) {
      if (error instanceof ApiError && error.code === "not_found") {
        return { status: "gone" };
      }

      throw error;
    }

    if (!isStillWriteStarter(starter)) {
      return { status: "signed-out" };
    }

    if (session.finished_at) {
      return { session, status: "finished" };
    }

    await publicApi().DELETE("/v1/workout-sessions/{id}", {
      params: { path: { id: sessionId } },
    });

    return { session, status: "discarded" };
  },
  mutationKey: DISCARD_WORKOUT_SESSION_MUTATION_KEY,
});

/** The pending finish of a Workout Session, or its pending discard. */
const pendingFilters = (
  mutationKey: string[],
  sessionId: string
): MutationFilters => ({
  mutationKey,
  // SAFETY: Both mutation keys select mutations whose variables carry the session's id.
  predicate: (mutation) =>
    (mutation.state.variables as { sessionId: string } | undefined)
      ?.sessionId === sessionId,
  status: "pending",
});

export const finishingFilters = (sessionId: string): MutationFilters =>
  pendingFilters(FINISH_WORKOUT_SESSION_MUTATION_KEY, sessionId);

export const discardingFilters = (sessionId: string): MutationFilters =>
  pendingFilters(DISCARD_WORKOUT_SESSION_MUTATION_KEY, sessionId);

const planUpdateOf = (
  answer: { data: PlanUpdateAnswer } | undefined
): PlanUpdateAnswer => {
  if (!answer) {
    throw new ApiError("Public API answered without a Plan Update");
  }

  return answer.data;
};

/**
 * The Plan Update of a finished Workout Session (`GET
 * /v1/workout-sessions/{id}/plan-update`) as the API answers it: the
 * Exercise changes it made to its Routine, Exercises as slugs and weights in
 * `weight_unit`, without writing anything (`exerciseChangesOf` reads it).
 * Rejects with an `ApiError`.
 */
export const fetchPlanUpdate = async (
  sessionId: string
): Promise<PlanUpdateAnswer> => {
  const { data } = await publicApi().GET(
    "/v1/workout-sessions/{id}/plan-update",
    { params: { path: { id: sessionId } } }
  );

  return planUpdateOf(data);
};

export interface ApplyPlanUpdateVariables {
  sessionId: string;
}

/**
 * Applies the Plan Update in one transaction (`POST
 * /v1/workout-sessions/{id}/plan-update`) and answers what it applied. Once
 * applied there are no changes, so a retried apply never writes twice.
 * Rejects with an `ApiError`.
 */
export const useApplyPlanUpdateMutation = createMutation<
  PlanUpdateAnswer,
  ApplyPlanUpdateVariables
>({
  mutationFn: async ({ sessionId }: ApplyPlanUpdateVariables) => {
    const { data } = await publicApi().POST(
      "/v1/workout-sessions/{id}/plan-update",
      { params: { path: { id: sessionId } } }
    );

    return planUpdateOf(data);
  },
});

/** A finished Workout Session as History lists it, from the Public API. */
export type WorkoutSessionHistoryEntry = WorkoutSessionSummary;

/** Every finished Workout Session of the User, and the unit their volumes are in. */
export interface WorkoutSessionHistory {
  sessions: WorkoutSessionHistoryEntry[];
  weightUnit: components["schemas"]["WeightUnit"];
}

/** The Public API's largest page of Workout Sessions. */
const HISTORY_PAGE_SIZE = 50;

/** Reads of every page tried before keeping one that changed while it was read. */
const HISTORY_READ_ATTEMPTS = 3;

/** One read of every page, and whether nothing changed while it was read. */
const readHistoryPages = async (): Promise<
  WorkoutSessionHistory & { consistent: boolean }
> => {
  const sessions = new Map<string, WorkoutSessionHistoryEntry>();
  let weightUnit: WorkoutSessionHistory["weightUnit"] | null = null;
  let consistent = true;
  let total: number | null = null;

  const readPage = async (offset: number): Promise<void> => {
    const { data } = await publicApi().GET("/v1/workout-sessions", {
      params: {
        query: { limit: HISTORY_PAGE_SIZE, offset, status: "finished" },
      },
    });

    if (!data) {
      throw new ApiError("Public API answered without Workout Sessions");
    }

    // Another unit or total: the measurement system changed, or a session
    // was finished or deleted (shifting the rest by one), between two pages.
    consistent &&=
      (weightUnit === null || data.weight_unit === weightUnit) &&
      (total === null || data.total === total);
    weightUnit = data.weight_unit;
    ({ total } = data);

    for (const session of data.data) {
      sessions.set(session.id, session);
    }

    if (!data.hasMore || data.data.length === 0) {
      return;
    }

    await readPage(offset + data.data.length);
  };

  await readPage(0);

  return {
    consistent: consistent && sessions.size === total,
    sessions: [...sessions.values()].toSorted(
      (a, b) =>
        new Date(b.started_at).getTime() - new Date(a.started_at).getTime()
    ),
    weightUnit: weightUnit ?? "kg",
  };
};

/**
 * Every finished Workout Session, newest start first, read through
 * `GET /v1/workout-sessions` page after page until none follow: month counts
 * and monthly totals need all of them, so no page size may cut them short.
 * A read that changed while it ran (a session finished or deleted between
 * two pages, or the measurement system changed) is read again, up to
 * `HISTORY_READ_ATTEMPTS` times, then kept. Rejects with an `ApiError`.
 */
export const fetchWorkoutSessionHistory =
  async (): Promise<WorkoutSessionHistory> => {
    const readAttempt = async (
      attempt: number
    ): Promise<WorkoutSessionHistory> => {
      const { consistent, ...history } = await readHistoryPages();

      if (consistent || attempt === HISTORY_READ_ATTEMPTS) {
        return history;
      }

      return await readAttempt(attempt + 1);
    };

    return await readAttempt(1);
  };

/** History's read: every finished Workout Session. */
export const WORKOUT_SESSION_HISTORY_QUERY_KEY = ["workout-sessions-history"];

export const useWorkoutSessionHistoryQuery = createQuery<WorkoutSessionHistory>(
  {
    fetcher: fetchWorkoutSessionHistory,
    queryKey: WORKOUT_SESSION_HISTORY_QUERY_KEY,
  }
);
