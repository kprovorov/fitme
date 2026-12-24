import { asUser } from "@fitme/db";
import { getProfile } from "@fitme/services/profile";
import { defineTool } from "eve/tools";
import { z } from "zod";

import { requireConversationOwner } from "../lib/owner";

export default defineTool({
  description:
    "Get the user's profile: age, gender, height, weight, their measurement system and its units, and their training preferences: goal, experience_level, frequency (workouts a week), workout_duration (minutes) and place (gym or home). Any of them except the measurement system may be null, which means the user hasn't said: never guess or make up a value for one.",
  async execute(_input, ctx) {
    const userId = requireConversationOwner(ctx.session.auth);

    const profile = await asUser(
      userId,
      async (tx) => await getProfile(tx, userId)
    );

    if (!profile) {
      return { error: "Profile not found" };
    }

    // Every Training preference answered, null when the User hasn't said
    return {
      ...profile,
      experience_level: profile.experience_level ?? null,
      frequency: profile.frequency ?? null,
      goal: profile.goal ?? null,
      place: profile.place ?? null,
      workout_duration: profile.workout_duration ?? null,
    };
  },
  inputSchema: z.object({}),
});
