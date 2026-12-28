import type { ProfileWithUnits } from "@fitme/services/profile";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import type { ToolContext } from "../context.js";
import { asJson, READ_ONLY, requireFound, withServices } from "./helpers.js";

/**
 * The Profile with every Training preference present: `getProfile` always
 * answers them, but its type leaves them optional, so one left out is `null`
 * (not said) rather than missing from the answer.
 */
const withEveryAnswer = (profile: ProfileWithUnits) => ({
  ...profile,
  experience_level: profile.experience_level ?? null,
  frequency: profile.frequency ?? null,
  goal: profile.goal ?? null,
  place: profile.place ?? null,
  workout_duration: profile.workout_duration ?? null,
});

export const registerProfileTools = (server: McpServer, ctx: ToolContext) => {
  server.registerTool(
    "get_profile",
    {
      annotations: READ_ONLY,
      description:
        "Returns the authenticated user's profile: gender, age, height, weight and measurement_system, plus the `units` every weight/height in Fitme is expressed in (metric = kg/cm, us/uk = lbs/in), and their training preferences: goal, place, experience_level, frequency (workouts a week) and workout_duration (minutes), goal, place and experience_level taking the values list_plan_options lists. The training preferences are how the user wants to train: use them as the starting point for a new plan, while a plan keeps its own details (changing the profile never changes a plan). Any answer but measurement_system can be `null`, gender, age, height and weight included: the user hasn't said, so never guess or fill it in; ask the user if you need it. Use the profile to tailor plans and to interpret or enter weights.",
      inputSchema: z.object({}),
      title: "Get profile",
    },
    withServices(ctx, async (_args, services) =>
      asJson(
        withEveryAnswer(
          requireFound(
            await services.getProfile(),
            "No profile found: the user has not completed onboarding in the Fitme app yet."
          )
        )
      )
    )
  );
};
