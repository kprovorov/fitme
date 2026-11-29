import { z } from "zod";

import type { LifetimeTotalsFigures } from "~/components/profile/lifetime-totals-stats";

export const LIFETIME_TOTALS_CARD = "arnold-lifetime-totals-card";

const total = z.number().nonnegative();

/**
 * What `show_lifetime_totals` answers (`readLifetimeTotals` in
 * `apps/arnold`, the Public API's Lifetime totals, flat): the qualifying
 * Workout Sessions' count, summed duration in seconds and volume in
 * `weight_unit`. Fields the card doesn't draw are left out, so a newer Arnold
 * adding one still draws.
 */
const ShownLifetimeTotalsSchema = z.object({
  duration_seconds: total,
  volume: total,
  weight_unit: z.enum(["kg", "lbs"]),
  workout_count: total.int(),
});

/**
 * The Lifetime totals a `show_lifetime_totals` result carries, or `null`
 * when the result isn't one this build can read (a malformed result, or a
 * shape from a newer Arnold), which draws no card.
 */
export const shownLifetimeTotals = (
  result: unknown
): LifetimeTotalsFigures | null => {
  const parsed = ShownLifetimeTotalsSchema.safeParse(result);

  return parsed.success ? parsed.data : null;
};
