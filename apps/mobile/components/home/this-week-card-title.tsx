import { View } from "react-native";
import type { SFSymbol } from "sf-symbols-typescript";

import { SymbolImage } from "~/components/symbol-image";
import { Text } from "~/components/ui/text";

/** What a This Week value shows while it's unread: loading, or a failed read. */
export const UNAVAILABLE = "—";

/**
 * How far a day's initial under its circle or bar grows with the text size:
 * seven share the card's width, so at the largest sizes they'd collide on
 * the smallest iPhone. VoiceOver reads the days in the card's label.
 */
export const DAY_INITIAL_MAX_FONT_SCALE = 2;

/**
 * A This Week card's title (Figma's Card Title): a muted SF Symbol and the
 * card's name in Subhead Emphasized, both `muted-foreground`, never lime.
 */
export const ThisWeekCardTitle = ({
  icon,
  title,
}: {
  icon: SFSymbol;
  title: string;
}) => (
  <View className="flex-row items-center gap-1.5">
    <SymbolImage
      className="text-subhead-emphasized text-muted-foreground"
      name={icon}
    />
    <Text className="text-subhead-emphasized text-muted-foreground shrink">
      {title}
    </Text>
  </View>
);
