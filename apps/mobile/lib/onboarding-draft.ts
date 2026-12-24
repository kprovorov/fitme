import {
  experienceLevels,
  genders,
  goals,
  MAX_AGE,
  MAX_BODY_DECIMALS,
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
const emptyOnboardingDraft = (
  ownerId: string | null,
  now: number
): OnboardingDraft => ({
  answers: {},
  measurementSystem: null,
  ownerId,
  skippedFrom: null,
  updatedAt: now,
});

const listeners = new Set<() => void>();

/** Tells every subscriber the draft was written or deleted. */
const notifyDraftChange = () => {
  for (const listener of listeners) {
    listener();
  }
};

/**
 * Calls `listener` whenever the draft is written or deleted, so a screen
 * still mounted under the one that changed it (height under weight) shows
 * what's stored now. Answers the unsubscribe.
 */
export const subscribeToOnboardingDraft = (
  listener: () => void
): (() => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

/**
 * The stored draft as it is now, as a string that only changes when the
 * draft does: a snapshot for `useSyncExternalStore`.
 */
export const onboardingDraftSnapshot = (): string | undefined =>
  storage.getString(DRAFT_KEY);

const parsedDraft = (raw: string): OnboardingDraft | null => {
  try {
    const parsed = DraftSchema.safeParse(JSON.parse(raw));

    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

/**
 * The stored draft as it is, whoever it belongs to. One it can't read, or in
 * an older format, is none, and is removed so nothing of it lingers.
 */
const storedDraft = (): OnboardingDraft | null => {
  const raw = storage.getString(DRAFT_KEY);

  if (raw === undefined) {
    return null;
  }

  const draft = parsedDraft(raw);

  if (draft === null) {
    storage.remove(DRAFT_KEY);
  }

  return draft;
};

/**
 * Stores the draft, checked as it will be read back: a write that wouldn't
 * read back (a height before its units, an answer out of bounds) is a bug in
 * its caller, so it throws rather than lose every answer on the next read.
 */
const storeDraft = (draft: OnboardingDraft) => {
  const parsed = DraftSchema.safeParse(draft);

  if (!parsed.success) {
    throw new Error(
      `Onboarding draft not stored: ${parsed.error.issues.map(({ message, path }) => `${path.join(".")} ${message}`).join("; ")}`
    );
  }

  storage.set(DRAFT_KEY, JSON.stringify(parsed.data));
  notifyDraftChange();
};

const isExpired = (draft: OnboardingDraft, now: number) =>
  now - draft.updatedAt >= ONBOARDING_DRAFT_TTL_MS;

/** Whether `userId` (none when signed out) may read this draft. */
const isReadableBy = (draft: OnboardingDraft, userId: string | null) =>
  draft.ownerId === null || draft.ownerId === userId;

/**
 * The draft `onboardingDraftSnapshot` answered, as `readOnboardingDraft`
 * would answer it to `userId`, but without removing anything: for a screen
 * rendering from the live snapshot.
 */
export const onboardingDraftIn = (
  snapshot: string | undefined,
  userId: string | null,
  now: number = Date.now()
): OnboardingDraft | null => {
  const draft = snapshot === undefined ? null : parsedDraft(snapshot);

  return draft === null || !isReadableBy(draft, userId) || isExpired(draft, now)
    ? null
    : draft;
};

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
 * `userId` is the signed-in User, or none only while nobody is: the change is
 * made on the draft `readOnboardingDraft` answers them, or on an empty one
 * when that's none, so another User's draft is replaced, never read. An
 * unowned draft written by a signed-in User becomes theirs.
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

  storeDraft(next);

  return next;
};

/**
 * Makes a draft with no owner `userId`'s alone, as they sign in, and deletes
 * one another User left (an account switched with no sign-out seen between).
 * Answers their draft, or none. Taking it isn't a change, so its 7 days go on.
 */
export const claimOnboardingDraft = (
  userId: string,
  now: number = Date.now()
): OnboardingDraft | null => {
  const stored = storedDraft();

  if (stored !== null && !isReadableBy(stored, userId)) {
    forgetOnboardingDraft();

    return null;
  }

  const draft = readOnboardingDraft(userId, now);

  if (draft === null || draft.ownerId === userId) {
    return draft;
  }

  const claimed: OnboardingDraft = { ...draft, ownerId: userId };
  storeDraft(claimed);

  return claimed;
};

/** Deletes the draft, whoever it belongs to: once it's saved to the Profile. */
export const forgetOnboardingDraft = () => {
  storage.remove(DRAFT_KEY);
  notifyDraftChange();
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

// `updateProfile`'s factors (`packages/services/src/profile.ts`). The draft
// keeps the converted value unrounded, so switching back and forth returns
// the value picked; `confirmedOnboardingAnswers` rounds it to the Profile's
// decimals.
const INCHES_PER_CM = 0.393701;
const LBS_PER_KG = 2.20462;

const isImperial = (system: MeasurementSystem) => system !== "metric";

/** The answer times `factor`, held to `max`, the bound in either units. */
const convertAnswer = (
  answer: OnboardingAnswer<number> | undefined,
  factor: number,
  max: number
): OnboardingAnswer<number> | undefined => {
  if (answer === undefined) {
    return undefined;
  }

  const convert = (value: number) => Math.min(value * factor, max);

  return {
    confirmed: answer.confirmed === null ? null : convert(answer.confirmed),
    picked: convert(answer.picked),
  };
};

/**
 * The draft in `system`'s units: a height and weight already given are
 * converted (cm and inches, kg and pounds; `us` and `uk` share both), each
 * keeping whether it was confirmed, and held to the Profile's bounds, which
 * are the same number in either units.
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
    toImperial ? INCHES_PER_CM : 1 / INCHES_PER_CM,
    MAX_BODY_HEIGHT
  );

  const weight = convertAnswer(
    draft.answers.weight,
    toImperial ? LBS_PER_KG : 1 / LBS_PER_KG,
    MAX_BODY_WEIGHT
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

const BODY_SCALE = 10 ** MAX_BODY_DECIMALS;

/** A height or weight at the Profile's decimals; none stays none. */
const bodyValue = (value: number | null | undefined) =>
  value === null || value === undefined
    ? null
    : Math.round(value * BODY_SCALE) / BODY_SCALE;

/**
 * The answers the User confirmed, and nothing they only picked: what onboarding
 * saves, with height and weight at the Profile's decimals.
 */
export const confirmedOnboardingAnswers = ({
  answers,
}: OnboardingDraft): ConfirmedOnboardingAnswers => ({
  age: answers.age?.confirmed ?? null,
  experience_level: answers.experience_level?.confirmed ?? null,
  frequency: answers.frequency?.confirmed ?? null,
  gender: answers.gender?.confirmed ?? null,
  goal: answers.goal?.confirmed ?? null,
  height: bodyValue(answers.height?.confirmed),
  place: answers.place?.confirmed ?? null,
  weight: bodyValue(answers.weight?.confirmed),
  workout_duration: answers.workout_duration?.confirmed ?? null,
});
