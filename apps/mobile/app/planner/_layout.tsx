import { PortalHost } from "@rn-primitives/portal";
import { Stack } from "expo-router";

import { useScreenBackground } from "~/hooks/screen-background";
import { SCROLL_EDGE_EFFECTS } from "~/lib/constants";

const Layout = () => {
  const screenBackground = useScreenBackground();

  return (
    <>
      <Stack
        screenOptions={{
          contentStyle: screenBackground,
          headerBackButtonDisplayMode: "minimal",
          headerTitleStyle: {
            fontFamily: "NunitoSans-Bold",
            fontWeight: "bold",
          },
          // headerShown: false,
          headerTransparent: true,
          scrollEdgeEffects: SCROLL_EDGE_EFFECTS,
        }}
      />
      <PortalHost />
    </>
  );
};

export default Layout;
