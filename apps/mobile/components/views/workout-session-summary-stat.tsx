import { useTranslation } from "react-i18next";
import { View } from "react-native";
import type { SFSymbol } from "sf-symbols-typescript";

import { SymbolImage } from "~/components/symbol-image";
import { Text } from "~/components/ui/text";

interface WorkoutSessionSummaryStatProps {
  icon: SFSymbol;
  /** What VoiceOver reads for the value, when the bare number isn't enough: `3 sets`. */
  spokenValue?: string;
  title: string;
  value: string;
}

/**
 * One stat of the Summary's Stats card (Figma's Summary Stat, 2185:884): a
 * muted icon and title over the value in Mono, read by VoiceOver as one
 * element, the title then the spoken value.
 */
const WorkoutSessionSummaryStat = ({
  icon,
  spokenValue,
  title,
  value,
}: WorkoutSessionSummaryStatProps) => {
  const { t } = useTranslation();

  return (
    <View
      accessibilityLabel={t("workoutSummary.statLabel", {
        title,
        value: spokenValue ?? value,
      })}
      accessible
      className="items-start gap-1"
    >
      <View className="flex-row items-center gap-1">
        <SymbolImage
          className="text-footnote text-muted-foreground"
          name={icon}
        />
        <Text className="text-footnote text-muted-foreground">{title}</Text>
      </View>
      <Text className="text-mono-title-2-semibold text-foreground">
        {value}
      </Text>
    </View>
  );
};

export default WorkoutSessionSummaryStat;
