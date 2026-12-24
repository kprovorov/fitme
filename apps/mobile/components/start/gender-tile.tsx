import { Pressable } from "react-native";
import type { SFSymbol } from "sf-symbols-typescript";

import { SymbolImage } from "~/components/symbol-image";
import { Text } from "~/components/ui/text";
import { cn } from "~/lib/utils";

/** Figma's figure is 56 pt tall, which SF Symbols draws at this point size. */
const FIGURE_POINT_SIZE = 48;

interface GenderTileProps {
  icon: SFSymbol;
  label: string;
  onPress: () => void;
  selected: boolean;
  testID?: string;
}

/**
 * One answer to the gender question (Figma's Onboarding v2 / Gender): a tall
 * card with a standing figure over its label, the figure and the stroke
 * `primary` while it's picked. VoiceOver reads it as a radio button with its
 * state. Like the option tiles, the padding gives back what the thicker
 * stroke takes.
 */
export const GenderTile = ({
  icon,
  label,
  onPress,
  selected,
  testID,
}: GenderTileProps) => (
  <Pressable
    accessibilityLabel={label}
    accessibilityRole="radio"
    accessibilityState={{ checked: selected }}
    className={cn(
      "bg-card border-continuous rounded-card min-h-40 flex-1 items-center justify-center gap-3",
      selected ? "border-primary border-2 p-3.5" : "border-border border p-3.75"
    )}
    onPress={onPress}
    testID={testID}
  >
    <SymbolImage
      className={selected ? "text-primary" : "text-foreground"}
      name={icon}
      size={FIGURE_POINT_SIZE}
    />
    <Text className="text-body-emphasized text-foreground text-center">
      {label}
    </Text>
  </Pressable>
);
