import { z } from "zod";

export const PLAN_CARD = "arnold-plan-card";

/** What `show_plan` answers: the Plan's id. */
const ShownPlan = z.object({ plan_id: z.string() });

/**
 * The Plan a `show_plan` result names, or `null` when the result isn't one
 * (a malformed result draws no card).
 */
export const shownPlanId = (result: unknown): string | null => {
  const parsed = ShownPlan.safeParse(result);

  return parsed.success ? parsed.data.plan_id : null;
};
