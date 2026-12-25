import { Stack } from "expo-router";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, useWindowDimensions, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { NOTE_EDITOR_KEYBOARD_OFFSET } from "~/components/notes/note-editor";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { H4 } from "~/components/ui/typography";
import WorkoutView from "~/components/views/workout-view";
import { WorkoutFinishSuggestion } from "~/components/workouts/workout-finish-suggestion";
import WorkoutStats from "~/components/workouts/workout-stats";
import WorkoutUnavailable from "~/components/workouts/workout-unavailable";
import { useDiscardWorkout } from "~/hooks/discard-workout";
import { useEndedWorkout } from "~/hooks/ended-workout";
import { useFinishWorkout } from "~/hooks/finish-workout";
import { useWorkoutQuery } from "~/hooks/queries/workouts";

/** Past this text scale Finish goes under the name, which would break mid-word. */
const STACKED_FONT_SCALE = 1.4;

interface WorkoutScreenProps {
  workoutId: string;
}

/**
 * A Workout: its name with Finish while it runs, its stats, then a
 * card per exercise whose sets are logged right there, and a header menu
 * discarding it while it's open. Both workout routes
 * (from a plan, and `/workouts/:id`) render it.
 */
const WorkoutScreen = ({ workoutId }: WorkoutScreenProps) => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale > STACKED_FONT_SCALE;

  // A failed refresh keeps the Workout on screen; with none read yet it's
  // the load error.
  const {
    data: workout,
    error,
    isError,
    refetch,
  } = useWorkoutQuery({
    variables: { workoutId },
  });

  useEndedWorkout(workoutId);

  const { confirmFinish, isFinishing } = useFinishWorkout(workoutId);

  const { confirmDiscard, discard, isDiscarding } =
    useDiscardWorkout(workoutId);

  const retry = useCallback(() => {
    void refetch();
  }, [refetch]);

  const isOpen = !!workout && !workout.finished_at;

  const renderContent = () => {
    if (workout) {
      return (
        <>
          <Card variant="ghost">
            <View className="gap-sm">
              <View
                className={
                  stacked
                    ? "gap-sm items-start"
                    : "gap-sm flex-row items-center"
                }
              >
                <H4 className={stacked ? undefined : "flex-1"}>
                  {workout.routine?.name}
                </H4>
                {isOpen ? (
                  <Button
                    disabled={isDiscarding}
                    fill={false}
                    isLoading={isFinishing}
                    label={t("workout.finish")}
                    onPress={() => confirmFinish(discard)}
                    size="lg"
                    testID="finish-workout-button"
                  />
                ) : null}
              </View>
              <WorkoutStats workout={workout} />
            </View>
          </Card>
          <WorkoutView workoutId={workoutId} workout={workout} />
        </>
      );
    }

    if (isError) {
      return (
        <WorkoutUnavailable
          error={error}
          onRetry={retry}
          title={t("workout.loadErrorTitle")}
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
      {/* The Routine's name and Finish head the content: the header goes back and has
          the menu. */}
      <Stack.Screen
        options={{
          headerBackButtonDisplayMode: "minimal",
          headerShown: true,
          headerTransparent: true,
          title: "",
          // Only an open Workout can be discarded.
          unstable_headerRightItems: () =>
            isOpen
              ? [
                  {
                    icon: {
                      name: "ellipsis",
                      type: "sfSymbol",
                    },
                    label: t("discardWorkout.options"),
                    menu: {
                      items: [
                        {
                          destructive: true,
                          disabled: isDiscarding || isFinishing,
                          icon: {
                            name: "trash",
                            type: "sfSymbol",
                          },
                          label: t("discardWorkout.action"),
                          onPress: () => confirmDiscard(workout, "menu"),
                          type: "action",
                        },
                      ],
                    },
                    type: "menu",
                  },
                ]
              : [],
        }}
      />
      <KeyboardAwareScrollView
        bottomOffset={NOTE_EDITOR_KEYBOARD_OFFSET}
        contentContainerClassName="gap-sm grow px-sm pt-xs"
        contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {renderContent()}
      </KeyboardAwareScrollView>
      <WorkoutFinishSuggestion
        isFinished={!!workout?.finished_at}
        workoutId={workoutId}
      />
    </>
  );
};

export default WorkoutScreen;
