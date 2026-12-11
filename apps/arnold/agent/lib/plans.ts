import type { AppLanguage } from "@fitme/core";
import type { ExerciseNote } from "@fitme/services/exercise-notes";
import { planVersion } from "@fitme/services/plan-proposals";
import type { PlanDetailWithRoutines } from "@fitme/services/plans";

import { withExerciseDetails } from "./exercises";

/**
 * A Routine as Arnold's tools show it: never its `cover`, which the services
 * may still answer (ADR 0030).
 */
const uncovered = <R extends { cover?: unknown }>({
  cover: _cover,
  ...routine
}: R): Omit<R, "cover"> => routine;

/** A Plan as Arnold's tools show it: no Routine carries a `cover`. */
export const planWithoutCovers = <
  P extends { routines: readonly { cover?: unknown }[] },
>(
  plan: P
) => ({ ...plan, routines: plan.routines.map(uncovered) });

/**
 * A Plan in full as Arnold's Plan reads answer it: its Routines under
 * `routines` (ADR 0029), every row id the services answer but a Routine's
 * `cover` (ADR 0030), each Exercise named from the new Library in the App
 * language with the User's Exercise note beside it, and the Plan's version
 * marker (`plan_version`), worked out from the Plan as it was read, which a
 * Plan Proposal that changes it hands back (ADR 0027).
 */
export const shownPlan = async (
  plan: PlanDetailWithRoutines,
  language: AppLanguage,
  notes: readonly ExerciseNote[]
) => {
  const { routines } = planWithoutCovers(plan);

  const named = await withExerciseDetails(
    routines.map(({ exercises }) => exercises),
    language,
    notes
  );

  return {
    ...plan,
    plan_version: planVersion(plan),
    routines: routines.map((routine, index) => ({
      ...routine,
      exercises: named[index],
    })),
  };
};
