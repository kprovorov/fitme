import { View } from "react-native";

/**
 * How far an onboarding screen's title grows with Dynamic Type: as far as
 * iOS's own Large Title does (34 pt at the default size, 60 pt at the
 * largest), as on Welcome.
 */
export const TITLE_MAX_FONT_SCALE = 60 / 34;

/**
 * Figma's scroll edge effects over an onboarding screen's `ScrollView`: what
 * scrolls under the top (`topHeight`: the header, or the status bar) and down
 * to the pinned button fades into the screen's color.
 */
export const EdgeFades = ({ topHeight }: { topHeight: number }) => (
  <>
    <View
      accessibilityElementsHidden
      className="from-background-gradient-from via-background-gradient-from absolute inset-x-0 top-0 bg-linear-to-b via-60% to-transparent"
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={{ height: topHeight }}
    />
    <View
      accessibilityElementsHidden
      className="from-background-gradient-to absolute inset-x-0 bottom-0 h-6 bg-linear-to-t to-transparent"
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
    />
  </>
);
