import { useAuth } from "@clerk/expo";
import { useState } from "react";

import {
  readOnboardingDraft,
  updateOnboardingDraft,
  withAnswer,
} from "~/lib/onboarding-draft";
import type {
  OnboardingAnswerValues,
  OnboardingQuestion,
} from "~/lib/onboarding-draft";

interface OnboardingAnswerState<Q extends OnboardingQuestion> {
  /** Confirms what's picked in the draft, as Continue does; nothing if none. */
  confirm: () => void;
  /** Picks `value`, kept in the draft unconfirmed, so a restart keeps it. */
  pick: (value: OnboardingAnswerValues[Q]) => void;
  /** What the question's screen shows as picked, none until something is. */
  picked: OnboardingAnswerValues[Q] | null;
}

/**
 * A question's answer in the onboarding draft (`~/lib/onboarding-draft`), the
 * one copy every onboarding screen reads and writes: what was picked shows
 * again when the User comes back to the question, after a restart too, and
 * only Continue confirms it. The draft is the signed-in User's, or anyone's
 * while nobody is signed in.
 */
export const useOnboardingAnswer = <Q extends OnboardingQuestion>(
  question: Q
): OnboardingAnswerState<Q> => {
  const owner = useAuth().userId ?? null;

  const [picked, setPicked] = useState<OnboardingAnswerValues[Q] | null>(
    () => readOnboardingDraft(owner)?.answers[question]?.picked ?? null
  );

  const pick = (value: OnboardingAnswerValues[Q]) => {
    setPicked(value);
    updateOnboardingDraft(owner, (draft) =>
      withAnswer(draft, question, value, { confirmed: false })
    );
  };

  const confirm = () => {
    if (picked === null) {
      return;
    }

    updateOnboardingDraft(owner, (draft) =>
      withAnswer(draft, question, picked, { confirmed: true })
    );
  };

  return { confirm, pick, picked };
};
