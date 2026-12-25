import { MAX_FREQUENCY, MIN_FREQUENCY } from "@fitme/core";
import type { ExperienceLevel, Goal, Place } from "@fitme/core";
import type { TFunction } from "i18next";

import { choiceLabels } from "~/lib/choices";
import { isExperienceLevel, isGoal, isPlace } from "~/lib/training-preferences";
import type { TrainingPreferences } from "~/lib/training-preferences";

/**
 * What a request for a new Plan asks Arnold for: the five Training
 * preferences (ADR 0034), each answered, and an optional note. The plan form
 * sends it from what the User checked there; onboarding sends it from their
 * answers, without the form.
 */
export interface PlanRequest {
  experience_level: ExperienceLevel;
  frequency: number;
  goal: Goal;
  note?: string;
  place: Place;
  workout_duration: number;
}

/**
 * The plan request as the message the User sends Arnold: their own text, so
 * it's in the App language, as they would write it, and Arnold answers in it.
 * An answer that isn't there has no line, so nothing is made up for it.
 */
export const planRequestMessage = (
  request: Partial<PlanRequest>,
  t: TFunction
): string => {
  const labels = choiceLabels(t);

  const { experience_level, frequency, goal, note, place, workout_duration } =
    request;

  return [
    t("planner.message.intro"),
    goal && t("planner.message.goal", { goal: labels.goal(goal) }),
    experience_level &&
      t("planner.message.experience", {
        experience: labels.experienceLevel(experience_level),
      }),
    workout_duration &&
      t("planner.message.duration", { count: workout_duration }),
    place && t("planner.message.place", { place: labels.place(place) }),
    frequency && t("planner.message.frequency", { count: frequency }),
    note && t("planner.message.note", { note }),
  ]
    .filter(Boolean)
    .join("\n");
};

/** The plan form's workout length slider, in minutes. */
export const WORKOUT_DURATION_SLIDER = {
  max: 120,
  min: 30,
  step: 15,
} as const;

/** The length the plan form starts on without a saved one, in minutes. */
const DEFAULT_WORKOUT_DURATION = 60;

/** Where the plan form starts without a saved place. */
const DEFAULT_PLACE: Place = "gym";

/**
 * The slider's step nearest a saved length: held to the slider's range, then
 * rounded to a step (a saved 50 minutes is 45).
 */
export const nearestWorkoutDurationStep = (minutes: number): number => {
  const { max, min, step } = WORKOUT_DURATION_SLIDER;
  const held = Math.min(max, Math.max(min, minutes));

  return min + Math.round((held - min) / step) * step;
};

/** What the plan form can start on: an answer it offers, or none. */
export interface PlanFormStart {
  experience_level?: ExperienceLevel;
  frequency?: number;
  goal?: Goal;
  place: Place;
  workout_duration: number;
}

const isFrequency = (value: number): boolean =>
  Number.isInteger(value) && value >= MIN_FREQUENCY && value <= MAX_FREQUENCY;

/**
 * The User's Training preferences as onboarding asks Arnold for a Plan with
 * them: exactly as saved (a 50-minute workout stays 50), one that's missing
 * or that this build doesn't know left out.
 */
export const planRequestOf = ({
  experience_level,
  frequency,
  goal,
  place,
  workout_duration,
}: TrainingPreferences): Partial<PlanRequest> => ({
  ...(experience_level !== null &&
    isExperienceLevel(experience_level) && { experience_level }),
  ...(frequency !== null && isFrequency(frequency) && { frequency }),
  ...(goal !== null && isGoal(goal) && { goal }),
  ...(place !== null && isPlace(place) && { place }),
  ...(workout_duration !== null &&
    workout_duration > 0 && { workout_duration }),
});

/**
 * Where the plan form starts from the User's Training preferences: each saved
 * answer the form offers, a saved length on its nearest step, and as today
 * for the rest (no goal, experience or days, a gym, 60 minutes). A value the
 * form can't offer (one a newer API knows, a length of nothing) counts as
 * none.
 */
export const planFormStartOf = (
  preferences: TrainingPreferences
): PlanFormStart => {
  const { experience_level, frequency, goal, place, workout_duration } =
    preferences;

  const start: PlanFormStart = {
    place: place !== null && isPlace(place) ? place : DEFAULT_PLACE,
    workout_duration:
      workout_duration !== null && workout_duration > 0
        ? nearestWorkoutDurationStep(workout_duration)
        : DEFAULT_WORKOUT_DURATION,
  };

  if (goal !== null && isGoal(goal)) {
    start.goal = goal;
  }

  if (experience_level !== null && isExperienceLevel(experience_level)) {
    start.experience_level = experience_level;
  }

  if (frequency !== null && isFrequency(frequency)) {
    start.frequency = frequency;
  }

  return start;
};
