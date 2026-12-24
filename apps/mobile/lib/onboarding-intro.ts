import type { IntroScene } from "~/lib/intro-images";
import type { OnboardingDraft } from "~/lib/onboarding-draft";
import { AFTER_QUESTIONS, resumeSteps } from "~/lib/onboarding-flow";
import type { OnboardingStep } from "~/lib/onboarding-flow";

/**
 * The intro's three screens (project "New onboarding", The flow), between
 * Welcome and the first question, in the order they're shown: each its own
 * route in `app/start/intro/`, so each sends its own screen event and the
 * system back goes through them, with the Scene its image is made from and
 * its texts.
 */
export const INTRO_SCREENS = [
  {
    route: "/start/intro/tracking",
    scene: "bench-press",
    catalogKey: "tracking",
  },
  {
    route: "/start/intro/plan-builder",
    scene: "plan-detail",
    catalogKey: "planBuilder",
  },
  {
    route: "/start/intro/arnold",
    scene: "arnold-plan-proposal",
    catalogKey: "arnold",
  },
] as const satisfies readonly {
  route: string;
  scene: IntroScene;
  /** Its title and line, under the catalogs' `onboarding.intro`. */
  catalogKey: string;
}[];

export type IntroRoute = (typeof INTRO_SCREENS)[number]["route"];

/** An intro screen's place among the three, from 0. */
export type IntroIndex = 0 | 1 | 2;

/** How many intro screens there are, which the dots show. */
export const INTRO_COUNT = INTRO_SCREENS.length;

/**
 * Where Continue on the intro screen at `index` leads: the next intro screen,
 * and from the last one the first question asked.
 */
export const introStepAfter = (
  index: IntroIndex
): IntroRoute | OnboardingStep =>
  INTRO_SCREENS[index + 1]?.route ?? resumeSteps(null)[0] ?? AFTER_QUESTIONS;

/** Whether the User has answered anything yet, picked or confirmed. */
const hasStartedAnswers = (draft: OnboardingDraft | null) =>
  draft !== null && Object.values(draft.answers).some(Boolean);

/**
 * The screens Get started opens, bottom to top: the intro's first one for a
 * User with no answers yet, and for one who comes back to answers they
 * started, straight to their question with the ones before it underneath,
 * never through the intro again.
 */
export const getStartedSteps = (
  draft: OnboardingDraft | null
): readonly (IntroRoute | OnboardingStep)[] =>
  hasStartedAnswers(draft) ? resumeSteps(draft) : [INTRO_SCREENS[0].route];
