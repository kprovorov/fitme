import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { LayoutChangeEvent } from "react-native";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScopedVariables } from "uniwind";

import { Button } from "~/components/ui/button";
import { Text } from "~/components/ui/text";
import WorkoutSessionSummaryView from "~/components/views/workout-session-summary-view";
import SessionUnavailable from "~/components/workout-sessions/session-unavailable";
import { useHeaderItemColors } from "~/hooks/header-item-colors";
import { useWorkoutSessionQuery } from "~/hooks/queries/workout-sessions";
import { isCelebration } from "~/lib/workout-summary";
import type { SummaryParams } from "~/lib/workout-summary";

/** Space between the content's end (or Continue) and the bottom. */
const BOTTOM_GAP = 16;

/** Back to what's under the Summary, or to the Workout tab with nothing there. */
const useSummaryBack = () => {
  const router = useRouter();

  return useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/");
    }
  }, [router]);
};

/**
 * The back item on Android, whose native stack draws no header items (the
 * iOS `unstable_headerLeftItems` below): a text button, as Home's Profile is.
 */
const AndroidBackButton = () => {
  const { t } = useTranslation();
  const goBack = useSummaryBack();

  return (
    <Pressable accessibilityRole="button" hitSlop={8} onPress={goBack}>
      <Text className="text-primary" variant="large">
        {t("common.back")}
      </Text>
    </Pressable>
  );
};

const renderAndroidBackButton = () => <AndroidBackButton />;

/**
 * The celebration's pinned Continue (Figma's Bottom Bar): above the safe
 * area, on the background so the content scrolling under it never shows
 * through.
 */
const ContinueBar = ({
  onContinue,
  onLayout,
}: {
  onContinue: () => void;
  onLayout: (event: LayoutChangeEvent) => void;
}) => {
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();

  return (
    <ScopedVariables
      variables={{
        "--summary-bar-bottom": Math.max(insets.bottom, BOTTOM_GAP),
      }}
    >
      <View
        className="bg-background-gradient-to px-sm pt-sm absolute inset-x-0 bottom-0 pb-(--summary-bar-bottom)"
        onLayout={onLayout}
      >
        <Button
          label={t("workoutSummary.continue")}
          onPress={onContinue}
          size="lg"
        />
      </View>
    </ScopedVariables>
  );
};

/**
 * The Workout Summary, in one of two modes (`lib/workout-summary.ts`). The
 * celebration, opened by the app's own Finish, has no back item (the system
 * back gesture still pops to what's under it) and a pinned Continue to the
 * Workout tab. The History entry, every other way in, has a back item that
 * goes to the Workout tab when nothing is below, and no Continue.
 */
const WorkoutSessionSummaryScreen = () => {
  const params = useLocalSearchParams<SummaryParams & Record<string, string>>();
  const { workoutSessionId } = params;
  const celebrates = isCelebration(params);

  const router = useRouter();
  const { t } = useTranslation();
  const itemColors = useHeaderItemColors();

  // Finishing shows its answer here with no re-read; opened any other way
  // the session is read, and a failed read with none shown is the load error.
  const {
    data: workoutSession,
    error,
    isError,
    refetch,
  } = useWorkoutSessionQuery({
    variables: {
      sessionId: workoutSessionId,
    },
  });

  const retry = useCallback(() => {
    void refetch();
  }, [refetch]);

  const insets = useSafeAreaInsets();

  // Continue's height, safe area included: the content ends above it.
  const [barHeight, setBarHeight] = useState(0);

  const measureBar = useCallback((event: LayoutChangeEvent) => {
    setBarHeight(event.nativeEvent.layout.height);
  }, []);

  // `dismissTo`, never a `replace`: the tabs are usually underneath, so a
  // replace would stack a second set of them, each with its own Home.
  const handleContinue = useCallback(() => router.dismissTo("/"), [router]);

  const goBack = useSummaryBack();

  const backItems = useMemo(
    () => () => [
      {
        ...itemColors.plain,
        accessibilityLabel: t("common.back"),
        icon: { name: "chevron.left" as const, type: "sfSymbol" as const },
        label: t("common.back"),
        onPress: goBack,
        type: "button" as const,
      },
    ],
    [goBack, itemColors, t]
  );

  const showsContinue = celebrates && workoutSession !== undefined;

  const renderContent = () => {
    if (workoutSession) {
      return (
        <WorkoutSessionSummaryView
          isCelebration={celebrates}
          workoutSession={workoutSession}
        />
      );
    }

    if (isError) {
      return (
        <SessionUnavailable
          error={error}
          onRetry={retry}
          title={t("workoutSession.loadErrorTitle")}
        />
      );
    }

    return (
      <View className="pt-lg items-center">
        <ActivityIndicator colorClassName="accent-foreground" />
      </View>
    );
  };

  return (
    <>
      {/* The date and the Routine's name head the content: no title. */}
      <Stack.Screen
        options={{
          headerBackVisible: false,
          headerShown: true,
          headerTransparent: true,
          title: "",
          // Android's native stack has no header items, so back is a text
          // button there; iOS shows the items below and ignores this.
          headerLeft:
            Platform.OS === "android" && !showsContinue
              ? renderAndroidBackButton
              : undefined,
          // The celebration drops its back item only once Continue shows: while
          // the session loads or fails to, back is the only way out.
          unstable_headerLeftItems: showsContinue ? undefined : backItems,
        }}
      />
      <ScrollView
        className="flex-1"
        contentContainerClassName="grow"
        contentContainerStyle={{
          paddingBottom: showsContinue
            ? barHeight + BOTTOM_GAP
            : insets.bottom + BOTTOM_GAP,
        }}
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
      >
        {renderContent()}
      </ScrollView>
      {showsContinue ? (
        <ContinueBar onContinue={handleContinue} onLayout={measureBar} />
      ) : null}
    </>
  );
};

export default WorkoutSessionSummaryScreen;
