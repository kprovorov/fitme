import { onboardingQuestions } from "~/lib/onboarding-draft";
import type {
  OnboardingDraft,
  OnboardingQuestion,
} from "~/lib/onboarding-draft";

/**
 * Each onboarding question's own route (project "New onboarding", The
 * questions), in `app/start/`. A question without one isn't built yet, so it
 * isn't asked: it's left out of the order, while the progress still counts
 * all nine.
 */
const QUESTION_ROUTES = {
  age: "/start/age",
  experience_level: "/start/experience",
  frequency: "/start/days",
  gender: "/start/gender",
  goal: "/start/goal",
  height: "/start/height",
  place: "/start/place",
  weight: "/start/weight",
  workout_duration: "/start/length",
} as const satisfies Partial<Record<OnboardingQuestion, string>>;

type BuiltQuestion = keyof typeof QUESTION_ROUTES;

export type QuestionRoute = (typeof QUESTION_ROUTES)[BuiltQuestion];

/**
 * Where the questions lead once the last one is answered: the account step,
 * "Let's create your account" (Apple, Google or email).
 */
export const AFTER_QUESTIONS = "/start/account" as const;

/**
 * The one place in onboarding everyone with an account lands to have their
 * answers saved: once signed in from the account step, whichever way they
 * signed up or in (`~/lib/leave-after-sign-in`), and after the last question
 * for a User signed in already.
 */
export const AFTER_SIGN_IN = "/start/signed-in" as const;

/**
 * "You're all set", where the landing leads once the answers are saved: every
 * answer, to check and change. Its wheels are the routes under it.
 */
export const ONBOARDING_SUMMARY = "/start/summary" as const;

/** The wheels the summary opens, each its own route. */
export const SUMMARY_WHEELS = {
  age: `${ONBOARDING_SUMMARY}/age`,
  height: `${ONBOARDING_SUMMARY}/height`,
  weight: `${ONBOARDING_SUMMARY}/weight`,
} as const;

/**
 * "Got a promo code?", the sheet Get my plan opens over the summary for a
 * User who may have one (`stepBeforeArnold`).
 */
export const ONBOARDING_PROMO_CODE =
  `${ONBOARDING_SUMMARY}/promo-code` as const;

/**
 * "Your profile is saved", the sheet over the Workout tab for a User who left
 * onboarding's paywall without subscribing (`~/hooks/leave-onboarding`).
 */
export const PROFILE_SAVED = "/profile-saved" as const;

export type OnboardingStep =
  | QuestionRoute
  | typeof AFTER_QUESTIONS
  | typeof AFTER_SIGN_IN;

const isBuilt = (question: OnboardingQuestion): question is BuiltQuestion =>
  Object.hasOwn(QUESTION_ROUTES, question);

/** The questions that are asked, in the order they're asked. */
export const askedQuestions: readonly BuiltQuestion[] =
  onboardingQuestions.filter(isBuilt);

/** How many questions the progress counts: all nine, built or not. */
export const QUESTION_COUNT = onboardingQuestions.length;

/** A question's place among all nine, from 1. */
export const questionPosition = (question: OnboardingQuestion): number =>
  onboardingQuestions.indexOf(question) + 1;

/**
 * Where Continue on `question` leads: the next question asked, or on. After
 * the last one that's the account step, or, for a User who has an account
 * already, straight to the landing, which saves the answers.
 */
export const stepAfter = (
  question: OnboardingQuestion,
  { isSignedIn }: { isSignedIn: boolean }
): OnboardingStep => {
  const next = askedQuestions.find(
    (candidate) => questionPosition(candidate) > questionPosition(question)
  );

  if (next) {
    return QUESTION_ROUTES[next];
  }

  return isSignedIn ? AFTER_SIGN_IN : AFTER_QUESTIONS;
};

/**
 * The screens Get started opens, and Home for a User with no Profile, bottom
 * to top, so the User goes on from the first question asked that they haven't
 * confirmed, with the ones before it underneath for going back. With every
 * one confirmed it goes on past them.
 */
export const resumeSteps = (
  draft: OnboardingDraft | null
): readonly OnboardingStep[] => {
  const steps: OnboardingStep[] = [];

  for (const question of askedQuestions) {
    steps.push(QUESTION_ROUTES[question]);

    if ((draft?.answers[question]?.confirmed ?? null) === null) {
      return steps;
    }
  }

  return [...steps, AFTER_QUESTIONS];
};
