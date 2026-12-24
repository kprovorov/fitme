import { router } from "expo-router";
import { useTranslation } from "react-i18next";

import { BodyWheel } from "~/components/start/body-wheel";
import { QuestionScreen } from "~/components/start/question-screen";
import { UnitTabs } from "~/components/start/unit-tabs";
import { useNavigateOnce } from "~/hooks/navigate-once";
import { useBodyAnswer } from "~/hooks/onboarding-body";
import { stepAfter } from "~/lib/onboarding-flow";

/**
 * The onboarding question about the User's height (Figma's Onboarding v2 /
 * Height, Metric and Imperial): the unit tabs under the caption, then the
 * wheel, in centimetres or in feet and inches. It starts on the usual height
 * for the gender confirmed before (178 cm, 5 ft 10 in for men; 165 cm,
 * 5 ft 5 in for women), so Continue is on; the starting value is an answer
 * only once Continue is tapped.
 */
const HeightQuestionScreen = () => {
  const { t } = useTranslation();

  const { confirm, pick, picked, switchUnits, system, units } =
    useBodyAnswer("height");

  const navigateOnce = useNavigateOnce();

  const goOn = () =>
    navigateOnce(() => {
      confirm();
      router.push(stepAfter("height"));
    });

  return (
    <QuestionScreen
      accessory={
        <UnitTabs onChange={switchUnits} question="height" units={units} />
      }
      canContinue
      caption={t("onboarding.questions.changeLater")}
      onContinue={goOn}
      question="height"
      title={t("onboarding.questions.height.title")}
    >
      <BodyWheel
        onChange={pick}
        question="height"
        system={system}
        value={picked}
      />
    </QuestionScreen>
  );
};

export default HeightQuestionScreen;
