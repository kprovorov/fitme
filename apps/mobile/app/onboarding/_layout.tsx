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
          headerTitle: "",
          headerTransparent: true,
          scrollEdgeEffects: SCROLL_EDGE_EFFECTS,
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="profile" />
        <Stack.Screen name="promo-code" />
      </Stack>
      <PortalHost />
    </>
  );
};

export default Layout;
