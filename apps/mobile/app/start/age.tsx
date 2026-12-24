import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { BodyWheel } from "~/components/start/body-wheel";
import { QuestionScreen } from "~/components/start/question-screen";
import { UnitTabs } from "~/components/start/unit-tabs";
import { useNavigateOnce } from "~/hooks/navigate-once";
import { useOnboardingAnswer } from "~/hooks/onboarding-answer";
import { STARTING_AGE } from "~/lib/onboarding-body";
import { stepAfter } from "~/lib/onboarding-flow";

/**
 * The onboarding question about the User's age (Figma's Onboarding v2 /
 * Age): the wheel from 10 to 120 years, starting on 28, so Continue is on;
 * the starting value is an answer only once Continue is tapped. The wheel
 * sits where height's and weight's do, under the room their unit tabs take.
 */
const AgeQuestionScreen = () => {
  const { t } = useTranslation();

  const { confirm, pick, picked } = useOnboardingAnswer("age", {
    startsOn: STARTING_AGE,
  });

  const navigateOnce = useNavigateOnce();

  const goOn = () =>
    navigateOnce(() => {
      confirm();
      router.push(stepAfter("age"));
    });

  return (
    <QuestionScreen
      accessory={
        // Height's tabs, unseen and out of reach, so the wheel lines up
        // with theirs at every text size.
        <View
          accessibilityElementsHidden
          className="opacity-0"
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
        >
          <UnitTabs onChange={() => null} question="height" units="metric" />
        </View>
      }
      canContinue
      caption={t("onboarding.questions.changeLater")}
      onContinue={goOn}
      question="age"
      title={t("onboarding.questions.age.title")}
    >
      <BodyWheel
        onChange={pick}
        question="age"
        system="metric"
        value={picked ?? STARTING_AGE}
      />
    </QuestionScreen>
  );
};

export default AgeQuestionScreen;
