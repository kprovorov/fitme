import { router } from "expo-router";
import { useTranslation } from "react-i18next";

import { BodyWheel } from "~/components/start/body-wheel";
import { QuestionScreen } from "~/components/start/question-screen";
import { UnitTabs } from "~/components/start/unit-tabs";
import { useNavigateOnce } from "~/hooks/navigate-once";
import { useBodyAnswer } from "~/hooks/onboarding-body";
import { stepAfter } from "~/lib/onboarding-flow";

interface MeasuredQuestionProps {
  caption: string;
  question: "height" | "weight";
}

/**
 * Onboarding's height or weight question (Figma's Onboarding v2 / Height and
 * Weight, Metric and Imperial): the unit tabs under the caption, one setting
 * for both, then the wheel. It starts on the usual value for the gender
 * confirmed before, so Continue is on; the starting value is an answer only
 * once Continue is tapped.
 */
export const MeasuredQuestion = ({
  caption,
  question,
}: MeasuredQuestionProps) => {
  const { t } = useTranslation();

  const { confirm, pick, picked, switchUnits, system, units } =
    useBodyAnswer(question);

  const navigateOnce = useNavigateOnce();

  const goOn = () =>
    navigateOnce(() => {
      confirm();
      router.push(stepAfter(question));
    });

  return (
    <QuestionScreen
      accessory={
        <UnitTabs onChange={switchUnits} question={question} units={units} />
      }
      canContinue
      caption={caption}
      onContinue={goOn}
      question={question}
      title={t(`onboarding.questions.${question}.title`)}
    >
      <BodyWheel
        onChange={pick}
        question={question}
        system={system}
        value={picked}
      />
    </QuestionScreen>
  );
};
