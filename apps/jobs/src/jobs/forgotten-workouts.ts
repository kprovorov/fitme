import { withService } from "@fitme/db";
import type { Transaction } from "@fitme/db";
import { reportError } from "@fitme/observability/node";
import {
  closeForgottenWorkout,
  listForgottenWorkouts,
} from "@fitme/services/workouts";
import type { CloseForgottenWorkoutResult } from "@fitme/services/workouts";
import { sql } from "drizzle-orm";

import type { Job } from "../job.js";
import { AlreadyReportedError } from "../reported.js";

/**
 * How long into a run a new Workout may still be closed: well inside the
 * function's time limit (`maxDuration` in vercel.json, 300 s), so a run never
 * dies mid-close. What's left is the next run's.
 */
export const RUN_BUDGET_MS = 240_000;

/**
 * Longest any one transaction of the job may take, all its statements and
 * lock waits together, so a close started just inside the budget still ends
 * before the time limit (240 + 50 s < 300 s), however long an account deletion
 * holds its table locks. Postgres 17's `transaction_timeout`, which ends the
 * connection too, so a statement alone is bounded sooner, by
 * `STATEMENT_TIMEOUT_MS`, with an ordinary error.
 */
export const TRANSACTION_TIMEOUT_MS = 50_000;
const STATEMENT_TIMEOUT_MS = 20_000;

/**
 * After this many closes failing in a row the run stops: Postgres is likely
 * down, and every report would cost a flush and a Sentry event. The rest are
 * postponed to the next run.
 */
export const MAX_FAILURES_IN_A_ROW = 5;

type CloseStatus = CloseForgottenWorkoutResult["status"];

export interface ForgottenWorkoutsDeps {
  /** Closes one Workout in a transaction of its own. */
  closeWorkout: (workoutId: string) => Promise<CloseStatus>;
  /** The ids of every Forgotten Workout, in one transaction. */
  listWorkouts: () => Promise<readonly string[]>;
  log: (message: string) => void;
  /** Milliseconds on a monotonic clock. */
  now: () => number;
  reportError: (error: unknown, tags?: Record<string, string>) => Promise<void>;
}

/** `run` in a `withService` transaction of its own, under the timeouts. */
const inTransaction = async <T>(
  run: (tx: Transaction) => Promise<T>
): Promise<T> =>
  await withService(async (tx) => {
    // Set inside the transaction, so its timer starts here, just after BEGIN
    await tx.execute(
      sql`select set_config('transaction_timeout', ${`${TRANSACTION_TIMEOUT_MS}ms`}, true), set_config('statement_timeout', ${`${STATEMENT_TIMEOUT_MS}ms`}, true)`
    );

    return await run(tx);
  });

/** The real dependencies: the services through withService, Sentry, the console. */
const defaultDeps = (): ForgottenWorkoutsDeps => ({
  closeWorkout: async (workoutId) => {
    const { status } = await inTransaction(
      async (tx) => await closeForgottenWorkout(tx, workoutId)
    );

    return status;
  },
  listWorkouts: async () =>
    await inTransaction(async (tx) => await listForgottenWorkouts(tx)),
  log: (message) => {
    console.info(message);
  },
  now: () => performance.now(),
  reportError,
});

/** What became of one listed Workout. */
type Outcome = "discarded" | "failed" | "finished" | "leftAlone";

export interface ForgottenWorkoutsSummary {
  discarded: number;
  failed: number;
  finished: number;
  leftAlone: number;
  listed: number;
  /** Listed, but not tried: the run's budget ran out, or too many failed in a row. */
  postponed: number;
}

/**
 * Closes every Forgotten Workout (ADR 0024): lists them, then closes them one
 * after another, each in its own transaction, so one that fails is reported
 * and the rest still close; the next run tries it again. A run that nears the
 * function's time limit starts no new close, and the next run takes the rest.
 *
 * Every close checks again under its own row lock, so overlapping, repeated
 * and late runs are harmless: a Workout another run closed, or one with a set
 * logged since the list, is left alone.
 *
 * It logs and reports ids and counts only. A failing list rejects; so does a
 * run where any close failed, after the rest (each already reported).
 */
export const forgottenWorkouts = (
  {
    closeWorkout,
    listWorkouts,
    log,
    now,
    reportError: report,
  }: ForgottenWorkoutsDeps = defaultDeps()
): Job => {
  const closeOne = async (workoutId: string): Promise<Outcome> => {
    try {
      const status = await closeWorkout(workoutId);

      return status === "left_alone" ? "leftAlone" : status;
    } catch (error) {
      try {
        await report(error, { workout_id: workoutId });
      } catch {
        // A report that fails never stops the run; the run still fails
        console.error("Reporting a failed close failed");
      }

      return "failed";
    }
  };

  return async () => {
    const startedAt = now();
    const workoutIds = await listWorkouts();

    const summary: ForgottenWorkoutsSummary = {
      discarded: 0,
      failed: 0,
      finished: 0,
      leftAlone: 0,
      listed: workoutIds.length,
      postponed: 0,
    };

    let failuresInARow = 0;

    for (const [index, workoutId] of workoutIds.entries()) {
      if (
        now() - startedAt >= RUN_BUDGET_MS ||
        failuresInARow >= MAX_FAILURES_IN_A_ROW
      ) {
        summary.postponed = workoutIds.length - index;
        break;
      }

      // One after another, each in its own transaction: a run holds one
      // connection, and a Workout's close never waits on another's.
      // oxlint-disable-next-line eslint/no-await-in-loop, react-doctor/async-await-in-loop -- sequential on purpose
      const outcome = await closeOne(workoutId);
      summary[outcome] += 1;
      failuresInARow = outcome === "failed" ? failuresInARow + 1 : 0;
    }

    log(
      `forgotten-workouts: ${summary.listed} listed, ` +
        `${summary.finished} finished, ${summary.discarded} discarded, ` +
        `${summary.leftAlone} left alone, ${summary.failed} failed, ` +
        `${summary.postponed} postponed`
    );

    if (summary.failed > 0) {
      throw new AlreadyReportedError(
        `${summary.failed} of ${summary.listed} Forgotten Workouts failed to close`
      );
    }
  };
};
