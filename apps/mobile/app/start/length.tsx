import { formatCount, formatNumber } from "@fitme/i18n";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { QuestionScreen } from "~/components/start/question-screen";
import { ValueTile } from "~/components/start/value-tile";
import { useNavigateOnce } from "~/hooks/navigate-once";
import { useOnboardingAnswer } from "~/hooks/onboarding-answer";
import { useStackedLayout } from "~/hooks/stacked-layout";
import { useI18n } from "~/lib/i18n";
import { stepAfter } from "~/lib/onboarding-flow";

/** The workout lengths offered, in minutes (the spec's six). */
const WORKOUT_LENGTHS = [30, 45, 60, 75, 90, 120] as const;

/** Where it starts before the User picks (the spec's 60 minutes). */
const STARTING_LENGTH = 60;

/** The tiles two to a row, as Figma lays them out. */
const PAIRS = [0, 2, 4].map((start) => WORKOUT_LENGTHS.slice(start, start + 2));

/**
 * The onboarding question about how long a workout is (Figma's Onboarding v2
 * / Workout Length): six tiles two to a row, one a row at the accessibility
 * text sizes. It starts on 60 minutes, so Continue is on; the starting value
 * is an answer only once Continue is tapped. VoiceOver reads each tile's
 * minutes and whether it's picked.
 */
const LengthQuestionScreen = () => {
  const { t } = useTranslation();
  const i18n = useI18n();
  const stacked = useStackedLayout();

  const { confirm, pick, picked } = useOnboardingAnswer("workout_duration", {
    startsOn: STARTING_LENGTH,
  });

  const navigateOnce = useNavigateOnce();

  const goOn = () =>
    navigateOnce(() => {
      confirm();
      router.push(stepAfter("workout_duration"));
    });

  const tile = (minutes: number, inRow = false) => (
    <ValueTile
      accessibilityLabel={formatCount(i18n, "minutes", minutes)}
      className={inRow ? "flex-1" : undefined}
      key={minutes}
      onPress={() => pick(minutes)}
      selected={picked === minutes}
      testID={`option-${minutes}`}
      unit={t("onboarding.questions.length.unit")}
      value={formatNumber(i18n, minutes)}
    />
  );

  return (
    <QuestionScreen
      canContinue
      caption={t("onboarding.questions.length.caption")}
      onContinue={goOn}
      question="workout_duration"
      title={t("onboarding.questions.length.title")}
    >
      <View accessibilityRole="radiogroup" className="gap-2.5">
        {stacked
          ? WORKOUT_LENGTHS.map((minutes) => tile(minutes))
          : PAIRS.map((pair) => (
              <View className="flex-row gap-2.5" key={pair[0]}>
                {pair.map((minutes) => tile(minutes, true))}
              </View>
            ))}
      </View>
    </QuestionScreen>
  );
};

export default LengthQuestionScreen;
