import type { AppLanguage } from "@fitme/core";
import type { ExerciseNote } from "@fitme/services/exercise-notes";
import { planVersion } from "@fitme/services/plan-proposals";
import type { PlanDetailWithRoutines } from "@fitme/services/plans";

import { withExerciseDetails } from "./exercises";

/**
 * A Routine as Arnold's tools show it: never a `cover` (ADR 0030), which the
 * services no longer answer but a stale caller could still hand in.
 */
const uncovered = <R extends object>(
  routine: R & { cover?: unknown }
): Omit<R, "cover"> => {
  const { cover: _cover, ...rest } = routine;

  return rest;
};

/** A Plan as Arnold's tools show it: no Routine carries a `cover`. */
export const planWithoutCovers = <P extends { routines: readonly object[] }>(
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
