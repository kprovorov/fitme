import { router } from "expo-router";
import { View } from "react-native";
import type { SFSymbol } from "sf-symbols-typescript";

import { OptionTile } from "~/components/start/option-tile";
import { QuestionScreen } from "~/components/start/question-screen";
import { useNavigateOnce } from "~/hooks/navigate-once";
import { useOnboardingAnswer } from "~/hooks/onboarding-answer";
import type { OnboardingAnswerValues } from "~/lib/onboarding-draft";
import { stepAfter } from "~/lib/onboarding-flow";

/** The questions answered by picking one of a list of tiles. */
type ChoiceQuestionId = "experience_level" | "goal" | "place";

interface ChoiceQuestionProps<Q extends ChoiceQuestionId> {
  caption: string;
  /** An option's line under its label, if the question has them. */
  description?: (option: OnboardingAnswerValues[Q]) => string;
  icon: (option: OnboardingAnswerValues[Q]) => SFSymbol;
  label: (option: OnboardingAnswerValues[Q]) => string;
  /** Every answer, in the order shown. */
  options: readonly OnboardingAnswerValues[Q][];
  question: Q;
  title: string;
}

/**
 * An onboarding question answered from a list of tiles (goal, experience,
 * place): nothing picked at first, so Continue is off until something is,
 * then Continue confirms it and goes on to the next question.
 */
export const ChoiceQuestion = <Q extends ChoiceQuestionId>({
  caption,
  description,
  icon,
  label,
  options,
  question,
  title,
}: ChoiceQuestionProps<Q>) => {
  const { confirm, pick, picked } = useOnboardingAnswer(question);
  const navigateOnce = useNavigateOnce();

  const goOn = () =>
    navigateOnce(() => {
      confirm();
      router.push(stepAfter(question));
    });

  return (
    <QuestionScreen
      canContinue={picked !== null}
      caption={caption}
      onContinue={goOn}
      question={question}
      title={title}
    >
      <View accessibilityRole="radiogroup" className="gap-xs">
        {options.map((option) => (
          <OptionTile
            description={description?.(option)}
            icon={icon(option)}
            key={option}
            label={label(option)}
            onPress={() => pick(option)}
            selected={picked === option}
            testID={`option-${option}`}
          />
        ))}
      </View>
    </QuestionScreen>
  );
};
