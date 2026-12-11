import { Stack } from "expo-router";

import { useScreenBackground } from "~/hooks/screen-background";
import { SCROLL_EDGE_EFFECTS } from "~/lib/constants";

/**
 * The Plan editor's own stack, inside the modal the root layout presents, so
 * the Routine editor can be pushed over the Plan's.
 */
const PlanEditorLayout = () => {
  const screenBackground = useScreenBackground();

  return (
    <Stack
      screenOptions={{
        contentStyle: screenBackground,
        headerBackButtonDisplayMode: "minimal",
        headerTitleStyle: {
          fontFamily: "NunitoSans-Bold",
          fontWeight: "bold",
        },
        headerTransparent: true,
        scrollEdgeEffects: SCROLL_EDGE_EFFECTS,
      }}
    />
  );
};

export default PlanEditorLayout;
