import {
  experienceLevels,
  genders,
  goals,
  MAX_AGE,
  MAX_BODY_HEIGHT,
  MAX_BODY_WEIGHT,
  MAX_FREQUENCY,
  MAX_WORKOUT_DURATION_MINUTES,
  measurementSystems,
  MIN_AGE,
  MIN_FREQUENCY,
  places,
} from "@fitme/core";
import type {
  ExperienceLevel,
  Gender,
  Goal,
  MeasurementSystem,
  Place,
} from "@fitme/core";
import { z } from "zod";

import { storage } from "~/lib/mmkv";

/**
 * The onboarding questions, in the order they're asked, each named after the
 * Profile field its answer is saved to.
 */
export const onboardingQuestions = [
  "goal",
  "experience_level",
  "frequency",
  "workout_duration",
  "place",
  "gender",
  "age",
  "height",
  "weight",
] as const;

export type OnboardingQuestion = (typeof onboardingQuestions)[number];

/** What each question's answer is. Height and weight are in the draft's system. */
export interface OnboardingAnswerValues {
  age: number;
  experience_level: ExperienceLevel;
  frequency: number;
  gender: Gender;
  goal: Goal;
  height: number;
  place: Place;
  weight: number;
  workout_duration: number;
}

/**
 * One answer: what its screen shows as picked, and what the User confirmed by
 * tapping Continue on it (none until they did). Only the confirmed one is ever
 * saved, so going back and picking another without Continue keeps it.
 */
export interface OnboardingAnswer<T> {
  readonly confirmed: T | null;
  readonly picked: T;
}

export type OnboardingAnswers = {
  readonly [Q in OnboardingQuestion]?: OnboardingAnswer<
    OnboardingAnswerValues[Q]
  >;
};

/**
 * The one draft of onboarding answers on the phone (project "New onboarding",
 * Answers before there is an account): every onboarding screen reads and
 * writes it, and none keeps a copy of its own.
 */
export interface OnboardingDraft {
  readonly answers: OnboardingAnswers;
  /**
   * The units the User picked on height or weight, which the raw height and
   * weight are in; none until they picked one or gave either answer.
   */
  readonly measurementSystem: MeasurementSystem | null;
  /** The Clerk User it belongs to, once someone has signed in. */
  readonly ownerId: string | null;
  /** The question Skip was tapped on, or none. */
  readonly skippedFrom: OnboardingQuestion | null;
  /** When it last changed, in ms since the epoch. */
  readonly updatedAt: number;
}

/** A draft unchanged this long reads as none. */
export const ONBOARDING_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** A new format gets a new key, so an older draft is never read as this one. */
const DRAFT_KEY = "onboarding.draft.v1";

const answerOf = <T extends z.ZodType>(value: T) =>
  z.strictObject({ confirmed: value.nullable(), picked: value });

const AnswersSchema = z.strictObject({
  age: answerOf(z.number().int().min(MIN_AGE).max(MAX_AGE)).optional(),
  experience_level: answerOf(z.enum(experienceLevels)).optional(),
  frequency: answerOf(
    z.number().int().min(MIN_FREQUENCY).max(MAX_FREQUENCY)
  ).optional(),
  gender: answerOf(z.enum(genders)).optional(),
  goal: answerOf(z.enum(goals)).optional(),
  height: answerOf(z.number().positive().max(MAX_BODY_HEIGHT)).optional(),
  place: answerOf(z.enum(places)).optional(),
  weight: answerOf(z.number().positive().max(MAX_BODY_WEIGHT)).optional(),
  workout_duration: answerOf(
    z.number().int().positive().max(MAX_WORKOUT_DURATION_MINUTES)
  ).optional(),
});

const DraftSchema = z
  .strictObject({
    answers: AnswersSchema,
    measurementSystem: z.enum(measurementSystems).nullable(),
    ownerId: z.string().min(1).nullable(),
    skippedFrom: z.enum(onboardingQuestions).nullable(),
    updatedAt: z.number().int().nonnegative(),
  })
  // A height or weight means nothing without the units it's in.
  .refine(
    ({ answers, measurementSystem }) =>
      measurementSystem !== null ||
      (answers.height === undefined && answers.weight === undefined)
  );

/** A draft with nothing in it, as a new onboarding starts. */
export const emptyOnboardingDraft = (
  ownerId: string | null,
  now: number
): OnboardingDraft => ({
  answers: {},
  measurementSystem: null,
  ownerId,
  skippedFrom: null,
  updatedAt: now,
});

/** The stored draft as it is, whoever it belongs to; none for one it can't read. */
const storedDraft = (): OnboardingDraft | null => {
  const raw = storage.getString(DRAFT_KEY);

  if (raw === undefined) {
    return null;
  }

  try {
    const parsed = DraftSchema.safeParse(JSON.parse(raw));

    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

const isExpired = (draft: OnboardingDraft, now: number) =>
  now - draft.updatedAt >= ONBOARDING_DRAFT_TTL_MS;

/** Whether `userId` (none when signed out) may read this draft. */
const isReadableBy = (draft: OnboardingDraft, userId: string | null) =>
  draft.ownerId === null || draft.ownerId === userId;

/**
 * The draft for `userId` (none while signed out), or none: when there is
 * none, it can't be read or is in an older format, it hasn't changed for 7
 * days, or it belongs to another User. One with no owner is anyone's to read;
 * `claimOnboardingDraft` makes it theirs alone. Never throws.
 */
export const readOnboardingDraft = (
  userId: string | null,
  now: number = Date.now()
): OnboardingDraft | null => {
  const draft = storedDraft();

  if (draft === null || !isReadableBy(draft, userId)) {
    return null;
  }

  if (isExpired(draft, now)) {
    storage.remove(DRAFT_KEY);

    return null;
  }

  return draft;
};

/**
 * Changes the draft for `userId` and stores it, starting the 7 days again.
 * The change is made on the draft `readOnboardingDraft` answers, or on an
 * empty one when that's none, so another User's draft is replaced, never
 * read. An unowned draft written by a signed-in User becomes theirs.
 */
export const updateOnboardingDraft = (
  userId: string | null,
  change: (draft: OnboardingDraft) => OnboardingDraft,
  now: number = Date.now()
): OnboardingDraft => {
  const current =
    readOnboardingDraft(userId, now) ?? emptyOnboardingDraft(userId, now);

  const next: OnboardingDraft = {
    ...change(current),
    ownerId: current.ownerId ?? userId,
    updatedAt: now,
  };

  storage.set(DRAFT_KEY, JSON.stringify(next));

  return next;
};

/**
 * Makes a draft with no owner `userId`'s alone, as they sign in. Answers
 * their draft, or none when there's none to read or it's another User's.
 * Taking it isn't a change, so its 7 days go on.
 */
export const claimOnboardingDraft = (
  userId: string,
  now: number = Date.now()
): OnboardingDraft | null => {
  const draft = readOnboardingDraft(userId, now);

  if (draft === null || draft.ownerId === userId) {
    return draft;
  }

  const claimed: OnboardingDraft = { ...draft, ownerId: userId };
  storage.set(DRAFT_KEY, JSON.stringify(claimed));

  return claimed;
};

/** Deletes the draft: once it's saved to the Profile, and on sign-out. */
export const forgetOnboardingDraft = () => {
  storage.remove(DRAFT_KEY);
};

/**
 * Deletes a draft that belongs to someone, for when nobody is signed in:
 * however the session ended, a signed-in User's draft never outlives it. A
 * draft with no owner is the one onboarding is filling in before there is an
 * account, so it stays.
 */
export const forgetOwnedOnboardingDraft = () => {
  const draft = storedDraft();

  if (draft !== null && draft.ownerId !== null) {
    forgetOnboardingDraft();
  }
};

/**
 * The draft with `value` picked on `question`'s screen, and confirmed too when
 * the User tapped Continue. Only picking it leaves an answer confirmed before
 * as it was.
 */
export const withAnswer = <Q extends OnboardingQuestion>(
  draft: OnboardingDraft,
  question: Q,
  value: OnboardingAnswerValues[Q],
  { confirmed }: { confirmed: boolean }
): OnboardingDraft => {
  const answer: OnboardingAnswer<OnboardingAnswerValues[Q]> = {
    confirmed: confirmed ? value : (draft.answers[question]?.confirmed ?? null),
    picked: value,
  };

  return { ...draft, answers: { ...draft.answers, [question]: answer } };
};

/** The draft with Skip tapped on `question`. */
export const withSkip = (
  draft: OnboardingDraft,
  question: OnboardingQuestion
): OnboardingDraft => ({ ...draft, skippedFrom: question });

/** The draft with Skip taken back: the User went back and carried on. */
export const withoutSkip = (draft: OnboardingDraft): OnboardingDraft => ({
  ...draft,
  skippedFrom: null,
});

// `updateProfile`'s factors and rounding (`packages/services/src/profile.ts`),
// so a height or weight converted here is what the API would make of it.
const INCHES_PER_CM = 0.393701;
const LBS_PER_KG = 2.20462;

const round2 = (value: number) => Math.round(value * 100) / 100;

const isImperial = (system: MeasurementSystem) => system !== "metric";

const convertAnswer = (
  answer: OnboardingAnswer<number> | undefined,
  factor: number
): OnboardingAnswer<number> | undefined =>
  answer && {
    confirmed:
      answer.confirmed === null ? null : round2(answer.confirmed * factor),
    picked: round2(answer.picked * factor),
  };

/**
 * The draft in `system`'s units: a height and weight already given are
 * converted (cm and inches, kg and pounds; `us` and `uk` share both), each
 * keeping whether it was confirmed.
 */
export const withMeasurementSystem = (
  draft: OnboardingDraft,
  system: MeasurementSystem
): OnboardingDraft => {
  const from = draft.measurementSystem;

  if (from === null || isImperial(from) === isImperial(system)) {
    return { ...draft, measurementSystem: system };
  }

  const toImperial = isImperial(system);

  const height = convertAnswer(
    draft.answers.height,
    toImperial ? INCHES_PER_CM : 1 / INCHES_PER_CM
  );

  const weight = convertAnswer(
    draft.answers.weight,
    toImperial ? LBS_PER_KG : 1 / LBS_PER_KG
  );

  return {
    ...draft,
    answers: {
      ...draft.answers,
      ...(height && { height }),
      ...(weight && { weight }),
    },
    measurementSystem: system,
  };
};

/** Each question's confirmed answer, or none when the User only picked one. */
export type ConfirmedOnboardingAnswers = {
  readonly [Q in OnboardingQuestion]: OnboardingAnswerValues[Q] | null;
};

/** The answers the User confirmed, and nothing they only picked. */
export const confirmedOnboardingAnswers = ({
  answers,
}: OnboardingDraft): ConfirmedOnboardingAnswers => ({
  age: answers.age?.confirmed ?? null,
  experience_level: answers.experience_level?.confirmed ?? null,
  frequency: answers.frequency?.confirmed ?? null,
  gender: answers.gender?.confirmed ?? null,
  goal: answers.goal?.confirmed ?? null,
  height: answers.height?.confirmed ?? null,
  place: answers.place?.confirmed ?? null,
  weight: answers.weight?.confirmed ?? null,
  workout_duration: answers.workout_duration?.confirmed ?? null,
});
