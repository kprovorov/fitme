import { useAuth } from "@clerk/expo";
import { Redirect, Stack, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { ActivityIndicator, View } from "react-native";

import { leaveForWorkoutTab } from "~/lib/leave-for-workout-tab";
import { NEW_ONBOARDING_START } from "~/lib/new-onboarding";

/**
 * The one place in onboarding everyone lands once signed in from its account
 * step, whichever way they signed up or in (`~/lib/leave-after-sign-in`). It
 * takes the account step's place, so there's no going back to it, and the
 * swipe back is off. For now it goes straight on to the Workout tab; saving
 * the answers to the Profile comes here next. Signed out (a link), it's
 * Welcome.
 */
const SignedInScreen = () => {
  const { isLoaded, isSignedIn } = useAuth();

  useFocusEffect(
    useCallback(() => {
      if (isSignedIn) {
        leaveForWorkoutTab();
      }
    }, [isSignedIn])
  );

  if (isLoaded && !isSignedIn) {
    return <Redirect href={NEW_ONBOARDING_START} />;
  }

  return (
    <View className="flex-1 items-center justify-center">
      <Stack.Screen options={{ gestureEnabled: false }} />
      <ActivityIndicator colorClassName="accent-foreground" />
    </View>
  );
};

export default SignedInScreen;
