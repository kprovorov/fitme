import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

/**
 * Whether the system's Reduce Motion is on, following it while the app runs.
 * It reads as off until the system has answered, a moment after launch.
 * React Native's own, rather than Reanimated's `useReducedMotion`, for
 * screens that use no Reanimated: that one is read once at launch, and
 * loading it pulls Reanimated's native part into every test of the screen.
 */
export const useReduceMotion = (): boolean => {
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let current = true;

    const read = async () => {
      const enabled = await AccessibilityInfo.isReduceMotionEnabled();

      if (current) {
        setReduceMotion(enabled);
      }
    };

    read().catch(() => undefined);

    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduceMotion
    );

    return () => {
      current = false;
      subscription.remove();
    };
  }, []);

  return reduceMotion;
};
