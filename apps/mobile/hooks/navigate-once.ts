import { useFocusEffect } from "expo-router";
import { useCallback, useRef } from "react";

/**
 * Runs a screen's navigation once per visit: a second tap while the first
 * push is still animating does nothing, so a quick double tap never opens
 * the next screen twice. Coming back to the screen lets it go again.
 */
export const useNavigateOnce = (): ((navigate: () => void) => void) => {
  const navigating = useRef(false);

  useFocusEffect(
    useCallback(() => {
      navigating.current = false;
    }, [])
  );

  return (navigate) => {
    if (navigating.current) {
      return;
    }

    navigating.current = true;
    navigate();
  };
};
