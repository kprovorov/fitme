import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { SymbolImage } from "~/components/symbol-image";
import { Text } from "~/components/ui/text";

/** Which hero the Summary shows (Figma's Summary Hero tones). */
export type SummaryHeroTone = "celebration" | "finished" | "history";

interface SummaryHeroProps {
  /** The session's start date, already formatted. */
  date: string;
  tone: SummaryHeroTone;
  /** The Workout's name, or History's untitled-Workout name once it's gone. */
  workoutName: string;
}

/**
 * How far the hero's text follows Dynamic Type: at the largest sizes Title 1
 * is wider than a word fits, and iOS would split "Workout" across lines. The
 * name and the date stop at the same scale, so neither outgrows the title.
 */
const HERO_MAX_FONT_SCALE = 1.5;

/** The check heading a celebration: lime, or muted with nothing logged. */
const Check = ({ isMuted }: { isMuted: boolean }) =>
  isMuted ? (
    <View className="bg-secondary size-14 items-center justify-center rounded-full">
      <SymbolImage
        className="text-muted-foreground"
        name="checkmark"
        size={24}
      />
    </View>
  ) : (
    <SymbolImage
      className="text-primary"
      name="checkmark.circle.fill"
      size={56}
    />
  );

/**
 * The top of the Workout Summary (Figma's Summary Hero, 2185:913). After the
 * app's own Finish it celebrates: a check, "Workout Complete!" (or a muted
 * check and "Workout Finished" with nothing logged), the Workout's name in at
 * most two lines and the date. Every other way in it's the History entry: the
 * Workout's name as the title, then the date.
 */
const SummaryHero = ({ date, tone, workoutName }: SummaryHeroProps) => {
  const { t } = useTranslation();

  if (tone === "history") {
    return (
      <View className="px-sm pt-xs items-center gap-1">
        <Text
          accessibilityRole="header"
          maxFontSizeMultiplier={HERO_MAX_FONT_SCALE}
          className="text-title-1-emphasized text-foreground text-center"
        >
          {workoutName}
        </Text>
        <Text
          className="text-footnote text-muted-foreground text-center"
          maxFontSizeMultiplier={HERO_MAX_FONT_SCALE}
        >
          {date}
        </Text>
      </View>
    );
  }

  return (
    <View className="px-sm pt-xs items-center gap-1">
      <View className="pb-xs">
        <Check isMuted={tone === "finished"} />
      </View>
      <Text
        accessibilityRole="header"
        maxFontSizeMultiplier={HERO_MAX_FONT_SCALE}
        className="text-title-1-emphasized text-foreground text-center"
      >
        {tone === "finished"
          ? t("workoutSummary.finished")
          : t("workoutSummary.title")}
      </Text>
      <Text
        className="text-title-3-emphasized text-foreground text-center"
        maxFontSizeMultiplier={HERO_MAX_FONT_SCALE}
        numberOfLines={2}
      >
        {workoutName}
      </Text>
      <Text
        className="text-subhead text-muted-foreground text-center"
        maxFontSizeMultiplier={HERO_MAX_FONT_SCALE}
      >
        {date}
      </Text>
    </View>
  );
};

export default SummaryHero;
