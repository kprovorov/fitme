import { OpenAPIHono } from "@hono/zod-openapi";

import type { ApiEnv } from "../auth.js";
import { invalidRequest } from "../schemas.js";
import { WORKOUT_FAMILY, WORKOUT_SESSION_FAMILY } from "../workout-families.js";
import { arnoldModelsRoute } from "./arnold-models.js";
import { clientConfig } from "./client-config.js";
import { exerciseNotes } from "./exercise-notes.js";
import { exercises } from "./exercises.js";
import { muscleGroups } from "./muscle-groups.js";
import { plans } from "./plans.js";
import { profile } from "./profile.js";
import { weeklyGoals } from "./weekly-goals.js";
import { workoutExerciseRoutes } from "./workout-exercises.js";
import { workoutSetRoutes } from "./workout-sets.js";
import { workoutRoutes } from "./workouts.js";

/** The global routes, served without a caller. */
export const publicV1 = new OpenAPIHono({ defaultHook: invalidRequest });

publicV1.route("/arnold/models", arnoldModelsRoute);

publicV1.route("/client-config", clientConfig);

publicV1.route("/muscle-groups", muscleGroups);

/** The User-data routes: mounted after auth, so each has a verified caller. */
export const userV1 = new OpenAPIHono<ApiEnv>({ defaultHook: invalidRequest });

userV1.route("/exercise-notes", exerciseNotes);

userV1.route("/exercises", exercises);

userV1.route("/plans", plans);

userV1.route("/profile", profile);

userV1.route("/weekly-goals", weeklyGoals);

userV1.route("/workout-exercises", workoutExerciseRoutes(WORKOUT_FAMILY));

userV1.route(
  "/workout-session-exercises",
  workoutExerciseRoutes(WORKOUT_SESSION_FAMILY)
);

userV1.route("/workout-session-sets", workoutSetRoutes(WORKOUT_SESSION_FAMILY));

userV1.route("/workout-sessions", workoutRoutes(WORKOUT_SESSION_FAMILY));

userV1.route("/workout-sets", workoutSetRoutes(WORKOUT_FAMILY));

userV1.route("/workouts", workoutRoutes(WORKOUT_FAMILY));
