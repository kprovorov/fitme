import type { PlanProposalChanges } from "@fitme/services/plan-proposals";
import type {
  PlanDetailWithRoutines,
  PlanSummaryWithRoutines,
} from "@fitme/services/plans";
import type { WorkoutSessionDetail } from "@fitme/services/workout-sessions";

/**
 * The services' answers by the Routine names (ADR 0029), the only names they
 * answer: a test builds its fixture under the Routine name and hands a tool
 * exactly that, so a tool reading or answering an old name fails its test.
 *
 * A fixture sets only the keys its test reads, so it is cast to the services'
 * own answer type.
 */
export const servicesAnswer = <T>(answer: Partial<T>): T =>
  // SAFETY: every fixture sets the keys the tool under test reads
  answer as T;

/** A Plan as the services answer it: its Routines under `routines`. */
export const planAnswer = <P extends { routines: readonly unknown[] }>(
  plan: P
): P => ({ ...plan });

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
