import { useAuth } from "@clerk/expo";
import { router } from "expo-router";

import { useNavigateOnce } from "~/hooks/navigate-once";
import type { OnboardingQuestion } from "~/lib/onboarding-draft";
import { stepAfter } from "~/lib/onboarding-flow";

/**
 * Continue on an onboarding question asked in its turn: `confirm`s its answer
 * and goes on to the step after it (`stepAfter`), once per visit however
 * quickly it's tapped again.
 */
export const useContinueQuestion = (
  question: OnboardingQuestion,
  confirm: () => void
): (() => void) => {
  const isSignedIn = useAuth().isSignedIn === true;
  const navigateOnce = useNavigateOnce();

  return () =>
    navigateOnce(() => {
      confirm();
      router.push(stepAfter(question, { isSignedIn }));
    });
};
