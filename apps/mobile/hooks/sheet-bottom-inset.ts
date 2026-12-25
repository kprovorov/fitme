import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useStackedLayout } from "~/hooks/stacked-layout";

/**
 * What a sheet sized to its contents leaves free under them. iOS floats a
 * short sheet above the home indicator itself, but at the accessibility text
 * sizes the contents fill the screen, down to the indicator. Android's sheets
 * always reach the bottom.
 */
export const useSheetBottomInset = (): number => {
  const { bottom } = useSafeAreaInsets();
  const isStacked = useStackedLayout();

  return process.env.EXPO_OS === "android" || isStacked ? bottom : 0;
};
