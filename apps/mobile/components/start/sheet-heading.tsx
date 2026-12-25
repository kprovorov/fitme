import type { TextRef } from "@rn-primitives/types";
import type { RefObject } from "react";
import { View } from "react-native";

import { TITLE_MAX_FONT_SCALE } from "~/components/start/edge-fades";
import { SymbolImage } from "~/components/symbol-image";
import { Text } from "~/components/ui/text";
import { H2 } from "~/components/ui/typography";

/** The check over the title of a sheet that says something is done. */
export const SheetCheck = () => (
  <SymbolImage
    className="text-primary self-center"
    name="checkmark.circle.fill"
    size={56}
  />
);

/** A sheet's title and the line under it, centered as Figma draws them. */
export const SheetHeading = ({
  description,
  title,
  titleRef,
}: {
  description: string | null;
  title: string;
  titleRef?: RefObject<TextRef | null>;
}) => (
  <View className="gap-xs">
    <H2
      className="text-foreground text-center"
      maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE}
      ref={titleRef}
    >
      {title}
    </H2>
    {description === null ? null : (
      <Text className="text-muted-foreground text-center">{description}</Text>
    )}
  </View>
);
