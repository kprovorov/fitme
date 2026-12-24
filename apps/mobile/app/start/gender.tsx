import { genders } from "@fitme/core";
import type { Gender } from "@fitme/core";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import type { SFSymbol } from "sf-symbols-typescript";

import { GenderTile } from "~/components/start/gender-tile";
import { QuestionScreen } from "~/components/start/question-screen";
import { useNavigateOnce } from "~/hooks/navigate-once";
import { useOnboardingAnswer } from "~/hooks/onboarding-answer";
import { useStackedLayout } from "~/hooks/stacked-layout";
import { useChoiceLabels } from "~/lib/choices";
import { stepAfter } from "~/lib/onboarding-flow";
import { cn } from "~/lib/utils";

const GENDER_SYMBOLS: Record<Gender, SFSymbol> = {
  female: "figure.stand.dress",
  male: "figure.stand",
};

/**
 * The onboarding question about the User's gender: two tiles side by side,
 * one under the other at the accessibility text sizes. Nothing is picked at
 * first, so Continue is off until something is.
 */
const GenderQuestionScreen = () => {
  const { t } = useTranslation();
  const labels = useChoiceLabels();
  const stacked = useStackedLayout();
  const { confirm, pick, picked } = useOnboardingAnswer("gender");
  const navigateOnce = useNavigateOnce();

  const goOn = () =>
    navigateOnce(() => {
      confirm();
      router.push(stepAfter("gender"));
    });

  return (
    <QuestionScreen
      canContinue={picked !== null}
      caption={t("onboarding.questions.gender.caption")}
      onContinue={goOn}
      question="gender"
      title={t("onboarding.questions.gender.title")}
    >
      <View
        accessibilityRole="radiogroup"
        className={cn("gap-2.5", stacked ? "flex-col" : "flex-row")}
      >
        {genders.map((gender) => (
          <GenderTile
            icon={GENDER_SYMBOLS[gender]}
            key={gender}
            label={labels.gender(gender)}
            onPress={() => pick(gender)}
            selected={picked === gender}
            testID={`option-${gender}`}
          />
        ))}
      </View>
    </QuestionScreen>
  );
};

export default GenderQuestionScreen;
