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
  /**
   * What the question's screen shows as picked: what the draft holds, else
   * the starting value, else none.
   */
  picked: OnboardingAnswerValues[Q] | null;
}

interface OnboardingAnswerOptions<Q extends OnboardingQuestion> {
  /**
   * What a question that starts on a value (days, length) shows before the
   * User touches it. It's only shown: nothing is written until it's picked,
   * and Continue confirms it as an answer.
   */
  startsOn?: OnboardingAnswerValues[Q];
}

/**
 * A question's answer in the onboarding draft (`~/lib/onboarding-draft`), the
 * one copy every onboarding screen reads and writes: what was picked shows
 * again when the User comes back to the question, after a restart too, and
 * only Continue confirms it. The draft is the signed-in User's, or anyone's
 * while nobody is signed in.
 */
export const useOnboardingAnswer = <Q extends OnboardingQuestion>(
  question: Q,
  { startsOn }: OnboardingAnswerOptions<Q> = {}
): OnboardingAnswerState<Q> => {
  const owner = useAuth().userId ?? null;

  const [drafted, setDrafted] = useState<OnboardingAnswerValues[Q] | null>(
    () => readOnboardingDraft(owner)?.answers[question]?.picked ?? null
  );

  const picked = drafted ?? startsOn ?? null;

  const pick = (value: OnboardingAnswerValues[Q]) => {
    setDrafted(value);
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
