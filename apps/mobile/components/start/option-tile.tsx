import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";
import type { SFSymbol } from "sf-symbols-typescript";

import { SymbolImage } from "~/components/symbol-image";
import { Text } from "~/components/ui/text";
import { useStackedLayout } from "~/hooks/stacked-layout";
import { cn } from "~/lib/utils";

interface OptionTileProps {
  /** A line under the label (an experience level's years), if any. */
  description?: string;
  icon: SFSymbol;
  label: string;
  onPress: () => void;
  selected: boolean;
  testID?: string;
}

/**
 * One answer to an onboarding question (Figma's Onboarding / Option Tile):
 * a card with the answer's symbol in a tile, its label and line, and a
 * `primary` stroke, tile and check mark while it's picked. It grows with its
 * text; at the accessibility text sizes the text goes under the symbol and
 * the check mark, so a long word keeps the card's whole width. VoiceOver
 * reads it as a radio button with its state.
 *
 * Figma strokes inside the card without moving its content, so the padding
 * gives back what the thicker stroke takes: 16 pt either way.
 */
export const OptionTile = ({
  description,
  icon,
  label,
  onPress,
  selected,
  testID,
}: OptionTileProps) => {
  const { t } = useTranslation();
  const stacked = useStackedLayout();

  const symbol = (
    <View
      className={cn(
        "border-continuous size-11 items-center justify-center rounded-xl",
        selected ? "bg-primary" : "bg-secondary"
      )}
    >
      <SymbolImage
        className={cn(
          "text-body",
          selected ? "text-primary-foreground" : "text-foreground"
        )}
        name={icon}
      />
    </View>
  );

  const checkMark = selected ? (
    <SymbolImage
      className="text-title-3 text-primary"
      name="checkmark.circle.fill"
    />
  ) : null;

  const copy = (
    <View className={cn("gap-1", !stacked && "flex-1")}>
      <Text className="text-headline text-foreground">{label}</Text>
      {description ? (
        <Text className="text-footnote text-muted-foreground">
          {description}
        </Text>
      ) : null}
    </View>
  );

  return (
    <Pressable
      accessibilityLabel={
        description
          ? t("onboarding.questions.optionSpoken", { description, label })
          : label
      }
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      className={cn(
        "bg-card border-continuous rounded-card gap-sm",
        stacked ? "flex-col" : "flex-row items-center",
        description ? "min-h-22" : "min-h-19",
        selected
          ? "border-primary border-2 p-3.5"
          : "border-border border p-3.75"
      )}
      onPress={onPress}
      testID={testID}
    >
      {stacked ? (
        <>
          <View className="flex-row items-center justify-between">
            {symbol}
            {checkMark}
          </View>
          {copy}
        </>
      ) : (
        <>
          {symbol}
          {copy}
          {checkMark}
        </>
      )}
    </Pressable>
  );
};
