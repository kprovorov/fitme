import type { AppLanguage } from "@fitme/core";
import type { ExerciseNote } from "@fitme/services/exercise-notes";
import { planVersion } from "@fitme/services/plan-proposals";
import type {
  PlanDetailWithRoutines,
  PlanSummaryWithRoutines,
} from "@fitme/services/plans";

import { withExerciseDetails } from "./exercises";

/**
 * A Plan's Routines, read by the services' Routine name (ADR 0029). The
 * services always answer it beside the old `workouts`, as a twin no spread
 * sees; it's typed optional only until their contract.
 */
export const routinesOf = <R>(plan: { routines?: R[] }): R[] => {
  if (plan.routines === undefined) {
    throw new Error("The services answered a Plan without its routines");
  }

  return plan.routines;
};

/**
 * A Plan's own fields without its Routines under either name: a spread keeps
 * the old `workouts`, which the model never reads (ADR 0029).
 */
const planFields = <P extends { workouts: unknown }>({
  workouts: _oldName,
  ...fields
}: P) => fields;

/**
 * A Plan as `get_plans` answers it: its Routines under `routines`, never
 * under the old `workouts` (ADR 0029).
 */
export const listedPlan = (plan: PlanSummaryWithRoutines) => ({
  ...planFields(plan),
  routines: routinesOf(plan),
});

/**
 * A Plan in full as Arnold's Plan reads answer it: its Routines under
 * `routines` (ADR 0029), every row id the services answer, each Exercise
 * named from the new Library in the App language with the User's Exercise
 * note beside it, and the Plan's version marker (`plan_version`), worked out
 * from the Plan as it was read, which a Plan Proposal that changes it hands
 * back (ADR 0027).
 */
export const shownPlan = async (
  plan: PlanDetailWithRoutines,
  language: AppLanguage,
  notes: readonly ExerciseNote[]
) => {
  const routines = routinesOf(plan);

  const named = await withExerciseDetails(
    routines.map(({ exercises }) => exercises),
    language,
    notes
  );

  return {
    ...planFields(plan),
    plan_version: planVersion(plan),
    routines: routines.map((routine, index) => ({
      ...routine,
      exercises: named[index],
    })),
  };
};
