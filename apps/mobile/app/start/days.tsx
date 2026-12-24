import { MAX_FREQUENCY, MIN_FREQUENCY, range } from "@fitme/core";
import { formatNumber } from "@fitme/i18n";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { QuestionScreen } from "~/components/start/question-screen";
import { Slider } from "~/components/ui/slider";
import { Text } from "~/components/ui/text";
import { useNavigateOnce } from "~/hooks/navigate-once";
import { useOnboardingAnswer } from "~/hooks/onboarding-answer";
import { useI18n } from "~/lib/i18n";
import { stepAfter } from "~/lib/onboarding-flow";
import { cn } from "~/lib/utils";

/** Where the slider starts before the User moves it (the spec's 4 days). */
const STARTING_DAYS = 4;

/** Every whole day the slider stops on, 1 to 7. */
const DAYS = range(MIN_FREQUENCY, MAX_FREQUENCY);

/** A slide's value as a whole day within the bounds, whatever SwiftUI sent. */
const wholeDay = (value: number): number =>
  Math.min(MAX_FREQUENCY, Math.max(MIN_FREQUENCY, Math.round(value)));

/**
 * The onboarding question about how many days a week the User can train
 * (Figma's Onboarding v2 / Days per Week): the number in `primary` with its
 * unit, over the native slider from 1 to 7 that stops on whole days, the days
 * under it. It starts on 4, so Continue is on; the starting value is an
 * answer only once Continue is tapped. VoiceOver reads the slider's value as
 * "4 days a week" and moves it a day at a time.
 */
const DaysQuestionScreen = () => {
  const { t } = useTranslation();
  const i18n = useI18n();

  const { confirm, pick, picked } = useOnboardingAnswer("frequency", {
    startsOn: STARTING_DAYS,
  });

  const navigateOnce = useNavigateOnce();
  const days = picked ?? STARTING_DAYS;

  const slide = (value: number) => {
    const day = wholeDay(value);

    if (day !== days) {
      pick(day);
    }
  };

  const goOn = () =>
    navigateOnce(() => {
      confirm();
      router.push(stepAfter("frequency"));
    });

  return (
    <QuestionScreen
      canContinue
      caption={t("onboarding.questions.days.caption")}
      onContinue={goOn}
      question="frequency"
      title={t("onboarding.questions.days.title")}
    >
      <View className="items-center gap-7">
        <View
          accessibilityElementsHidden
          className="flex-row flex-wrap items-baseline justify-center gap-x-2.5"
          importantForAccessibility="no-hide-descendants"
        >
          <Text
            className="text-large-title-emphasized text-primary"
            testID="days-value"
          >
            {formatNumber(i18n, days)}
          </Text>
          <Text className="text-title-3 text-muted-foreground text-center">
            {t("onboarding.questions.days.unit", { count: days })}
          </Text>
        </View>
        <View className="w-full gap-1">
          <Slider
            accessibilityLabel={t("onboarding.questions.days.title")}
            accessibilityValue={t("onboarding.questions.days.spokenValue", {
              count: days,
            })}
            max={MAX_FREQUENCY}
            min={MIN_FREQUENCY}
            onValueChange={slide}
            step={1}
            testID="days-slider"
            value={days}
          />
          {/* Each day under the thumb's centre, which travels from half the
              thumb's 38 pt width in from either end. */}
          <View
            accessibilityElementsHidden
            className="flex-row justify-between"
            importantForAccessibility="no-hide-descendants"
          >
            {DAYS.map((day) => (
              <Text
                className={cn(
                  "text-mono-body-semibold w-9.5 text-center",
                  day === days ? "text-foreground" : "text-muted-foreground"
                )}
                key={day}
              >
                {formatNumber(i18n, day)}
              </Text>
            ))}
          </View>
        </View>
      </View>
    </QuestionScreen>
  );
};

export default DaysQuestionScreen;
