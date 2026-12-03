import type { PlanProposalChanges } from "@fitme/services/plan-proposals";
import type {
  PlanDetailWithRoutines,
  PlanSummaryWithRoutines,
} from "@fitme/services/plans";
import type { WorkoutSessionDetail } from "@fitme/services/workout-sessions";

/**
 * The services' answers by the Routine names alone (ADR 0029), as they answer
 * once their contract drops the old Workout names: a test builds its fixture
 * under the Routine name and hands a tool exactly that, so a tool still
 * reading or answering an old name fails its test.
 *
 * Until that contract the services' types still require the old names beside
 * the Routine ones, so a typed fake is cast to the services' own answer type.
 */
export const servicesAnswer = <T>(answer: Partial<T>): T =>
  // SAFETY: every fixture sets the Routine-named keys the tools read; the
  // only keys its type may still require beyond them are the old names the
  // services drop at their contract, which no tool reads
  answer as T;

/**
 * A Plan as the services answer it: its Routines under `routines`. The
 * services' own `planVersion` still reads them under the old `workouts` until
 * their contract, so the copy carries that as a hidden twin no spread,
 * `JSON.stringify` or tool output sees: a spread copy loses it, so build the
 * copy a test hashes with this too.
 */
export const planAnswer = <P extends { routines: readonly unknown[] }>(
  plan: P
): P => {
  const answer = { ...plan };

  Object.defineProperty(answer, "workouts", {
    configurable: true,
    enumerable: false,
    value: plan.routines,
    writable: true,
  });

  return answer;
};

/** A Plan in full as `getPlan` answers it, its Routines under `routines`. */
export const planDetailAnswer = (
  plan: Partial<PlanDetailWithRoutines> &
    Pick<PlanDetailWithRoutines, "routines">
): PlanDetailWithRoutines =>
  servicesAnswer<PlanDetailWithRoutines>(
    planAnswer({ ...plan, routines: plan.routines ?? [] })
  );

/** A Plan summary as `listPlans` answers it, its Routines under `routines`. */
export const planSummaryAnswer = (
  plan: Partial<PlanSummaryWithRoutines> &
    Pick<PlanSummaryWithRoutines, "routines">
): PlanSummaryWithRoutines =>
  servicesAnswer<PlanSummaryWithRoutines>(
    planAnswer({ ...plan, routines: plan.routines ?? [] })
  );

/** A Workout Session as the services answer it, its Routine under `routine`. */
export const sessionDetailAnswer = (
  session: Partial<WorkoutSessionDetail>
): WorkoutSessionDetail => servicesAnswer<WorkoutSessionDetail>(session);

/** A saved Plan Proposal's counts by the Routine names. */
interface RoutineCounts {
  exercisesAdded: number;
  exercisesRemoved: number;
  routinesAdded: number;
  routinesChanged: number;
  routinesRemoved: number;
  setsAdded: number;
  setsChanged: number;
  setsRemoved: number;
}

/** A saved Plan Proposal's counts as the services answer them. */
export const changesAnswer = (counts: RoutineCounts): PlanProposalChanges =>
  servicesAnswer<PlanProposalChanges>(counts);
