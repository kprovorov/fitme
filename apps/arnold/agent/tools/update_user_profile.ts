import {
  MAX_WORKOUT_DURATION_MINUTES,
  MAX_FREQUENCY,
  MIN_FREQUENCY,
} from "@fitme/core/limits";
import {
  experienceLevels,
  genders,
  goals,
  measurementSystems,
  places,
} from "@fitme/core/models";
import { asUser } from "@fitme/db";
import { updateProfile } from "@fitme/services/profile";
import { defineTool } from "eve/tools";
import { z } from "zod";

import { requireConversationOwner } from "../lib/owner";

export default defineTool({
  description:
    "Update the user's profile. All fields are optional — only provide the fields that need to change. Changing measurement_system converts every stored height and weight (profile, plans, workout history) to the new units; give height and weight in the new system's units. The training preferences (goal, experience_level, frequency, workout_duration, place) are how the user wants to train: set one when the user tells you it has changed, or pass null to clear it, which means the user hasn't said. Changing them never changes a plan or the weekly goal.",
  async execute(changes, ctx) {
    const userId = requireConversationOwner(ctx.session.auth);

    const profile = await asUser(
      userId,
      async (tx) => await updateProfile(tx, userId, changes)
    );

    return profile
      ? { profile, success: true }
      : { error: "Profile not found" };
  },
  inputSchema: z.object({
    age: z.number().int().min(10).max(120).optional(),
    experience_level: z
      .enum(experienceLevels)
      .nullable()
      .optional()
      .describe("null clears it"),
    frequency: z
      .number()
      .int()
      .min(MIN_FREQUENCY)
      .max(MAX_FREQUENCY)
      .nullable()
      .optional()
      .describe("Workouts a week; null clears it"),
    gender: z.enum(genders).optional(),
    goal: z.enum(goals).nullable().optional().describe("null clears it"),
    height: z.number().positive().optional(),
    measurement_system: z.enum(measurementSystems).optional(),
    place: z.enum(places).nullable().optional().describe("null clears it"),
    weight: z.number().positive().optional(),
    workout_duration: z
      .number()
      .int()
      .min(1)
      .max(MAX_WORKOUT_DURATION_MINUTES)
      .nullable()
      .optional()
      .describe("Minutes; null clears it"),
  }),
});
