import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Text } from "~/components/ui/text";

/**
 * A bar's text keeps its size whatever the text size, as the system's own
 * bar titles do: grown with Dynamic Type, "1/9" would push the bar out of
 * the header.
 */
const BAR_TEXT_FONT_SCALE = 1;

interface QuestionProgressProps {
  /** The question's place, from 1. */
  current: number;
  total: number;
  /** The header's room for it, from after the back button to the edge. */
  width: number;
}

/**
 * How far through the questions the User is (Figma's Onboarding v2 /
 * Progress): a lime fill on a track, then "1/9" in mono. VoiceOver reads it
 * as one element, "Question 1 of 9".
 */
export const QuestionProgress = ({
  current,
  total,
  width,
}: QuestionProgressProps) => {
  const { t } = useTranslation();

  return (
    <View
      accessibilityLabel={t("onboarding.questions.progressSpoken", {
        current,
        total,
      })}
      accessible
      className="flex-row items-center gap-3"
      style={{ width }}
      testID="question-progress"
    >
      <View className="bg-secondary h-1 flex-1 overflow-hidden rounded-full">
        <View
          className="bg-primary h-1 rounded-full"
          style={{ width: `${(current / total) * 100}%` }}
        />
      </View>
      <Text
        className="text-mono-footnote text-muted-foreground"
        maxFontSizeMultiplier={BAR_TEXT_FONT_SCALE}
      >
        {t("onboarding.questions.progress", { current, total })}
      </Text>
    </View>
  );
};
