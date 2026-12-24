import { Pressable } from "react-native";

import { Text } from "~/components/ui/text";
import { cn } from "~/lib/utils";

interface ValueTileProps {
  /** What VoiceOver reads for it: the value with its unit spelled out. */
  accessibilityLabel: string;
  /** Its share of a row (`flex-1`); none in a column, where it fits its text. */
  className?: string;
  onPress: () => void;
  selected: boolean;
  testID?: string;
  /** Its short unit after the value ("min"). */
  unit: string;
  /** The value, as the App language writes it. */
  value: string;
}

/**
 * One value to pick in onboarding (Figma's Onboarding / Option Tile): the
 * number in mono with its short unit after it, on a card that takes a
 * `primary` stroke and number while it's picked. It grows with its text.
 * VoiceOver reads it as a radio button with its state. Like the option
 * tiles, the padding gives back what the thicker stroke takes.
 */
export const ValueTile = ({
  accessibilityLabel,
  className,
  onPress,
  selected,
  testID,
  unit,
  value,
}: ValueTileProps) => (
  <Pressable
    accessibilityLabel={accessibilityLabel}
    accessibilityRole="radio"
    accessibilityState={{ checked: selected }}
    className={cn(
      "bg-card border-continuous rounded-card min-h-19 flex-row flex-wrap content-center items-baseline justify-center gap-x-1.5",
      selected
        ? "border-primary border-2 p-3.5"
        : "border-border border p-3.75",
      className
    )}
    onPress={onPress}
    testID={testID}
  >
    <Text
      className={cn(
        "text-mono-title-2-semibold",
        selected ? "text-primary" : "text-foreground"
      )}
    >
      {value}
    </Text>
    <Text className="text-subhead text-muted-foreground">{unit}</Text>
  </Pressable>
);
