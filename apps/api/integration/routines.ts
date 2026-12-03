import type { createPlan } from "@fitme/services/plans";

/** A Plan as the services answer it, whatever names it carries its Routines under. */
export type ServicesPlan = Awaited<ReturnType<typeof createPlan>>;

/**
 * A services answer's Routines, read by name: until the services' contract
 * (ADR 0029) they answer `routines` as a twin no spread keeps, after it as a
 * plain property.
 */
export const routinesOf = <R>(plan: { routines?: R[] }): R[] => {
  if (plan.routines === undefined) {
    throw new Error("The services answered a Plan without its `routines`");
  }

  return plan.routines;
};
