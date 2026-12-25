/**
 * "Your profile is saved" (FIT-1335; the iOS Figma file, Onboarding v2 /
 * Paywall Declined / Profile Saved): the sheet over the Workout tab for a
 * User who left onboarding's paywall without subscribing, telling them their
 * answers are kept and that Ask Arnold is the way back. The tabs open it as
 * onboarding closes (`~/hooks/profile-saved`) and nothing else does, so it
 * shows once. Got it, or a swipe, closes it. VoiceOver starts on the title.
 */
import { useAuth } from "@clerk/expo";
import type { TextRef } from "@rn-primitives/types";
import { router, useFocusEffect, useNavigation } from "expo-router";
import type { NativeStackNavigationProp } from "expo-router";
import type { ParamListBase } from "expo-router/react-navigation";
import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { AccessibilityInfo, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AndroidGrabber } from "~/components/grabber";
import { SheetCheck, SheetHeading } from "~/components/start/sheet-heading";
import { Button } from "~/components/ui/button";
import { isNewOnboardingOn } from "~/lib/new-onboarding";

/** The tabs underneath, or in the sheet's place for a link with none. */
const close = () => router.dismissTo("/");

/**
 * Puts VoiceOver on the title once the sheet has come up: iOS would start on
 * the sheet's grabber, and moving it any earlier is undone as the sheet lands.
 */
const useTitleFocus = () => {
  const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>();
  const title = useRef<TextRef>(null);

  useEffect(() => {
    const focusTitle = ({ data }: { data: { closing: boolean } }) => {
      if (!data.closing && title.current) {
        AccessibilityInfo.sendAccessibilityEvent(title.current, "focus");
      }
    };

    navigation.addListener("transitionEnd", focusTitle);

    return () => {
      navigation.removeListener("transitionEnd", focusTitle);
    };
  }, [navigation]);

  return title;
};

const ProfileSavedSheet = () => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { isLoaded, isSignedIn } = useAuth();
  const isOff = !isNewOnboardingOn();
  const isSignedOut = isLoaded && !isSignedIn;
  const title = useTitleFocus();

  // The session ended under it, or a link opened it with the new onboarding
  // off: the tabs know where to go.
  useFocusEffect(
    useCallback(() => {
      if (isOff || isSignedOut) {
        close();
      }
    }, [isOff, isSignedOut])
  );

  if (isOff) {
    return null;
  }

  return (
    // The sheet's root, so it's sized to its contents and scrolls once they
    // outgrow it.
    <ScrollView
      contentContainerStyle={
        // iOS floats the sheet above the home indicator itself.
        process.env.EXPO_OS === "android"
          ? { paddingBottom: insets.bottom }
          : undefined
      }
      stickyHeaderIndices={[0]}
      testID="profile-saved-sheet"
    >
      {/* Behind the grabber, so what scrolls under it doesn't show there. */}
      <View className="bg-background h-6">
        <AndroidGrabber />
      </View>
      <View className="gap-md px-sm pb-sm pt-3.5">
        <SheetCheck />
        <SheetHeading
          description={t("onboarding.profileSaved.description")}
          title={t("onboarding.profileSaved.title")}
          titleRef={title}
        />
        <Button
          label={t("onboarding.profileSaved.gotIt")}
          onPress={close}
          size="lg"
          testID="profile-saved-got-it"
        />
      </View>
    </ScrollView>
  );
};

export default ProfileSavedSheet;
