import { Stack } from "expo-router";

import { useScreenBackground } from "~/hooks/screen-background";
import { SCROLL_EDGE_EFFECTS } from "~/lib/constants";

const Layout = () => {
  const screenBackground = useScreenBackground();

  return (
    <Stack
      screenOptions={{
        contentStyle: screenBackground,
        scrollEdgeEffects: SCROLL_EDGE_EFFECTS,
      }}
    />
  );
};

export default Layout;
