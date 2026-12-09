import { asUser } from "@fitme/db";
import { listPlans } from "@fitme/services/plans";

import { routinesOf } from "./plans";

/** A Routine of one of the User's live Plans, by the ids as stored. */
export interface LiveRoutine {
  planId: string;
  routineId: string;
}

/**
 * The Routine `routineId` (a Plan's training day, ADR 0029) among the
 * User's live Plans, compared without case, or
 * `undefined` when none of them has it. Live Plans only, so a Routine of a
 * deleted Plan is never found; RLS and the service's own filter hide every
 * other User's. The Routine card's show tool, show_routine, reads it.
 */
export const findLiveRoutine = async (
  userId: string,
  routineId: string
): Promise<LiveRoutine | undefined> => {
  const plans = await asUser(userId, async (tx) => await listPlans(tx, userId));

  const wanted = routineId.toLowerCase();

  for (const plan of plans) {
    const routine = routinesOf(plan).find(
      ({ id }) => id.toLowerCase() === wanted
    );

    if (routine) {
      return { planId: plan.id, routineId: routine.id };
    }
  }

  return undefined;
};
