import {
  experienceLevels,
  goals,
  MAX_FREQUENCY,
  MAX_WORKOUT_DURATION_MINUTES,
  MIN_FREQUENCY,
  places,
} from "@fitme/core";
import { z } from "zod";

/**
 * The User's Training preferences (ADR 0034, `GLOSSARY.md`), as the Profile
 * holds them: each `null` until the User gives it. Read as they're stored,
 * so a value no menu offers (Arnold can save a 50-minute workout) shows as
 * it is, and plain strings, as the API types them.
 */
export interface TrainingPreferences {
  experience_level: string | null;
  frequency: number | null;
  goal: string | null;
  place: string | null;
  workout_duration: number | null;
}

export type TrainingPreference = keyof TrainingPreferences;

/** In the order the questions ask them and the Training list shows them. */
export const TRAINING_PREFERENCES = [
  "goal",
  "experience_level",
  "frequency",
  "workout_duration",
  "place",
] as const satisfies readonly TrainingPreference[];

/** The workout lengths a Training preference is picked from, in minutes. */
export const WORKOUT_DURATION_OPTIONS = [30, 45, 60, 75, 90, 120] as const;

/** None given: every Training preference `null`. */
export const NO_TRAINING_PREFERENCES: TrainingPreferences = {
  experience_level: null,
  frequency: null,
  goal: null,
  place: null,
  workout_duration: null,
};

/**
 * A Profile's Training preferences; without a Profile, or for one read
 * without them (an API from before them answers none), each `null`.
 */
export const trainingPreferencesOf = (
  profile: Partial<TrainingPreferences> | null | undefined
): TrainingPreferences => ({
  experience_level: profile?.experience_level ?? null,
  frequency: profile?.frequency ?? null,
  goal: profile?.goal ?? null,
  place: profile?.place ?? null,
  workout_duration: profile?.workout_duration ?? null,
});

/**
 * The Training preferences as `PATCH` and `PUT /v1/profile` take them: a
 * Plan's lists and bounds, `null` clearing one.
 */
const trainingPreferenceChangesSchema = z.object({
  experience_level: z.enum(experienceLevels).nullable().optional(),
  frequency: z
    .number()
    .int()
    .min(MIN_FREQUENCY)
    .max(MAX_FREQUENCY)
    .nullable()
    .optional(),
  goal: z.enum(goals).nullable().optional(),
  place: z.enum(places).nullable().optional(),
  workout_duration: z
    .number()
    .int()
    .min(1)
    .max(MAX_WORKOUT_DURATION_MINUTES)
    .nullable()
    .optional(),
});

export type TrainingPreferenceChanges = z.infer<
  typeof trainingPreferenceChangesSchema
>;

/**
 * The preferences of `values` that differ from `saved`, as a write takes
 * them: one cleared is `null`, one left `undefined` isn't part of the save,
 * and one the API would refuse (never what a menu offers, only a saved value
 * no menu has, which is never a change) is left out.
 */
export const trainingPreferenceChanges = (
  saved: TrainingPreferences,
  values: Partial<TrainingPreferences>
): TrainingPreferenceChanges =>
  trainingPreferenceChangesSchema.parse(
    Object.fromEntries(
      TRAINING_PREFERENCES.flatMap((field) => {
        const value = values[field];

        return value !== undefined &&
          value !== saved[field] &&
          trainingPreferenceChangesSchema.shape[field].safeParse(value).success
          ? [[field, value]]
          : [];
      })
    )
  );

// SAFETY: each list holds only string literals; the widened view stays readonly.
const isIn =
  <T extends string>(list: readonly T[]) =>
  (value: string): value is T =>
    (list as readonly string[]).includes(value);

/** Whether a saved goal is one of core's (a newer API may answer another). */
export const isGoal = isIn(goals);

/** Whether a saved experience level is one of core's. */
export const isExperienceLevel = isIn(experienceLevels);

/** Whether a saved place is one of core's. */
export const isPlace = isIn(places);
