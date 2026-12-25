import { initObservability, reportMissingEnv } from "@fitme/observability/node";

import { REQUIRED_ENV } from "./required-env.js";

initObservability({ service: "jobs" });

// On production, a lost env variable is reported before any run fails on it.
await reportMissingEnv(REQUIRED_ENV);

// Loaded only now, so pg and the rest are imported after observability has
// started and get instrumented (a static import would load them first).
const { createHandler } = await import("./create-handler.js");

const { forgottenWorkouts } = await import("./jobs/forgotten-workouts.js");

const { FORGOTTEN_WORKOUTS_MONITOR } = await import("./monitors.js");

// The private function Vercel Schedules calls (api/forgotten-workouts.js).
export const POST = createHandler(
  forgottenWorkouts(),
  FORGOTTEN_WORKOUTS_MONITOR
);
