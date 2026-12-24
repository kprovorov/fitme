import { router } from "expo-router";
import { useTranslation } from "react-i18next";

import { BodyWheel } from "~/components/start/body-wheel";
import { QuestionScreen } from "~/components/start/question-screen";
import { UnitTabs } from "~/components/start/unit-tabs";
import { useNavigateOnce } from "~/hooks/navigate-once";
import { useBodyAnswer } from "~/hooks/onboarding-body";
import { stepAfter } from "~/lib/onboarding-flow";

/**
 * The onboarding question about the User's weight (Figma's Onboarding v2 /
 * Weight, Metric and Imperial): the unit tabs under the caption, then the
 * wheel, in kilograms or pounds. It starts on the usual weight for the
 * gender confirmed before (80 kg, 176 lbs for men; 65 kg, 143 lbs for
 * women), so Continue is on; the starting value is an answer only once
 * Continue is tapped. Its tabs are height's units too.
 */
const WeightQuestionScreen = () => {
  const { t } = useTranslation();

  const { confirm, pick, picked, switchUnits, system, units } =
    useBodyAnswer("weight");

  const navigateOnce = useNavigateOnce();

  const goOn = () =>
    navigateOnce(() => {
      confirm();
      router.push(stepAfter("weight"));
    });

  return (
    <QuestionScreen
      accessory={
        <UnitTabs onChange={switchUnits} question="weight" units={units} />
      }
      canContinue
      caption={t("onboarding.questions.weight.caption")}
      onContinue={goOn}
      question="weight"
      title={t("onboarding.questions.weight.title")}
    >
      <BodyWheel
        onChange={pick}
        question="weight"
        system={system}
        value={picked}
      />
    </QuestionScreen>
  );
};

export default WeightQuestionScreen;
