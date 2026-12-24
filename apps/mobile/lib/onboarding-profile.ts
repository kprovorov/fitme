import type {
  ExperienceLevel,
  Gender,
  Goal,
  MeasurementSystem,
  Place,
} from "@fitme/core";

import type { AnalyticsEvents } from "~/lib/analytics";
import { confirmedOnboardingAnswers } from "~/lib/onboarding-draft";
import type { OnboardingDraft } from "~/lib/onboarding-draft";

/**
 * The onboarding draft as the new User's Profile (project "New onboarding",
 * Answers before there is an account): what `PUT /v1/profile` creates it
 * from. Pure, so the landing that saves it and Home, which sends a User back
 * there, follow the same rule.
 */
export interface OnboardingProfile {
  readonly age: number;
  readonly experience_level?: ExperienceLevel;
  readonly frequency?: number;
  readonly gender: Gender;
  readonly goal?: Goal;
  readonly height: number;
  readonly measurementSystem: MeasurementSystem;
  readonly place?: Place;
  readonly weight: number;
  readonly workout_duration?: number;
}

/**
 * The Profile the draft's confirmed answers make, in the draft's units (else
 * `fallbackSystem`, the phone's), each Training preference not given left
 * out. None while gender, age, height or weight isn't confirmed: `PUT
 * /v1/profile` still takes only a whole Profile (ADR 0035's rollout), so a
 * draft missing one is never saved with a value the User didn't give.
 */
export const onboardingProfileOf = (
  draft: OnboardingDraft | null,
  fallbackSystem: MeasurementSystem
): OnboardingProfile | null => {
  if (draft === null) {
    return null;
  }

  const answers = confirmedOnboardingAnswers(draft);
  const { age, gender, height, weight } = answers;

  if (age === null || gender === null || height === null || weight === null) {
    return null;
  }

  return {
    age,
    gender,
    height,
    measurementSystem: draft.measurementSystem ?? fallbackSystem,
    weight,
    ...(answers.goal !== null && { goal: answers.goal }),
    ...(answers.experience_level !== null && {
      experience_level: answers.experience_level,
    }),
    ...(answers.frequency !== null && { frequency: answers.frequency }),
    ...(answers.workout_duration !== null && {
      workout_duration: answers.workout_duration,
    }),
    ...(answers.place !== null && { place: answers.place }),
  };
};

/** Whether the draft's confirmed answers make a whole Profile, in any units. */
export const makesWholeProfile = (draft: OnboardingDraft | null): boolean =>
  onboardingProfileOf(draft, "metric") !== null;

/**
 * `Profile Filled`'s properties for the Profile onboarding saved: every
 * answer given, one not given left out, the units as `weight_unit`.
 */
export const profileFilledProperties = ({
  measurementSystem,
  height: _height,
  weight: _weight,
  ...answers
}: OnboardingProfile): AnalyticsEvents["Profile Filled"] => ({
  ...answers,
  weight_unit: measurementSystem,
});

/** A Profile as the Public API answers it, as far as onboarding saves it. */
interface SavedProfile {
  readonly age: number | null;
  readonly experience_level?: string | null;
  readonly frequency?: number | null;
  readonly gender: string | null;
  readonly goal?: string | null;
  readonly height: number | null;
  readonly measurement_system: string;
  readonly place?: string | null;
  readonly weight: number | null;
  readonly workout_duration?: number | null;
}

/**
 * Whether `profile` is exactly what saving `answers` makes: every answer and
 * the units, a Training preference not given empty. A Profile read after a
 * save whose answer was lost is that save's only when it is.
 */
export const isProfileOf = (
  profile: SavedProfile,
  answers: OnboardingProfile
): boolean =>
  profile.measurement_system === answers.measurementSystem &&
  profile.age === answers.age &&
  profile.gender === answers.gender &&
  profile.height === answers.height &&
  profile.weight === answers.weight &&
  (profile.goal ?? null) === (answers.goal ?? null) &&
  (profile.experience_level ?? null) === (answers.experience_level ?? null) &&
  (profile.frequency ?? null) === (answers.frequency ?? null) &&
  (profile.workout_duration ?? null) === (answers.workout_duration ?? null) &&
  (profile.place ?? null) === (answers.place ?? null);
