import { NativeTabs } from "expo-router/native-tabs";
import { ThemeProvider } from "expo-router/react-navigation";
import { useTranslation } from "react-i18next";

import Authenticated from "~/components/authenticated";
import { useNavigationTheme } from "~/hooks/navigation-theme";
import { useProfileSavedSheet } from "~/hooks/profile-saved";
import { getTabSymbol, TAB_TITLE_KEYS } from "~/lib/tabs";

// Native drops a request to select a tab that was made before the User's last
// tap in the tab bar, so a late render never takes them back off the tab they
// tapped. The patched expo-router asks at once instead of in a deferred render
// (patches/, FIT-1438).
const NATIVE_TABS_PROPS = { rejectStaleNavStateUpdates: true };

const TabLayout = () => {
  const navigationTheme = useNavigationTheme();
  const { t } = useTranslation();
  useProfileSavedSheet();

  return (
    <Authenticated>
      <ThemeProvider value={navigationTheme}>
        <NativeTabs
          minimizeBehavior="onScrollDown"
          tintColor={navigationTheme.colors.primary}
          unstable_nativeProps={NATIVE_TABS_PROPS}
        >
          {/* A group, so its index is the app's "/" route. */}
          <NativeTabs.Trigger name="(home)">
            <NativeTabs.Trigger.Icon sf={getTabSymbol("(home)")} />
            <NativeTabs.Trigger.Label>
              {t(TAB_TITLE_KEYS["(home)"])}
            </NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>

          <NativeTabs.Trigger name="history">
            <NativeTabs.Trigger.Icon sf={getTabSymbol("history")} />
            <NativeTabs.Trigger.Label>
              {t(TAB_TITLE_KEYS.history)}
            </NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>

          <NativeTabs.Trigger name="arnold">
            <NativeTabs.Trigger.Icon sf={getTabSymbol("arnold")} />
            <NativeTabs.Trigger.Label>
              {t(TAB_TITLE_KEYS.arnold)}
            </NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>

          <NativeTabs.Trigger name="library">
            <NativeTabs.Trigger.Icon sf={getTabSymbol("library")} />
            <NativeTabs.Trigger.Label>
              {t(TAB_TITLE_KEYS.library)}
            </NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
        </NativeTabs>
      </ThemeProvider>
    </Authenticated>
  );
};

export default TabLayout;
