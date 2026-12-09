import type { createPlan } from "@fitme/services/plans";

/** A Plan as the services answer it, its Routines under `routines` (ADR 0029). */
export type ServicesPlan = Awaited<ReturnType<typeof createPlan>>;
