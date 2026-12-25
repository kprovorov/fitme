import { useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert } from "react-native";

import { ExerciseRowSymbol } from "~/components/exercises/exercise-row";
import ExercisesView from "~/components/views/exercises-view";
import { useEndedWorkout } from "~/hooks/ended-workout";
import { holdWorkoutChoiceKeys } from "~/hooks/ending-workout";
import {
  newEquipmentChoiceKey,
  useEquipmentChoiceOpening,
} from "~/hooks/equipment-choice";
import { reportExerciseAdded } from "~/hooks/exercise-picker-adds";
import { useHeaderSearch } from "~/hooks/header-search";
import {
  isMuscleGroup,
  newMuscleChoiceKey,
  useMuscleChoiceOpening,
} from "~/hooks/muscle-choice";
import {
  useCreateWorkoutExerciseMutation,
  useReplaceWorkoutExerciseMutation,
} from "~/hooks/queries/workout-exercises";
import { WORKOUT_QUERY_KEY } from "~/hooks/queries/workouts";
import {
  hasRefusingWorkoutEnded,
  mayMeanWorkoutEnded,
} from "~/hooks/refused-workout-write";
import { analytics } from "~/lib/analytics";
import type { ExerciseSummary } from "~/lib/exercises";
import { workoutEditFailureMessage } from "~/lib/workout-edit-failure";

/**
 * The Exercise picker, a page sheet over an open Workout Session: adds the
 * picked Exercise, or, given `replaceExerciseId` (a Workout Session Exercise),
 * swaps it in place, starting on `muscleGroup` (the replaced one's first).
 * It searches from the native header search bar, empty on every open, and
 * narrows the list by Muscle group and Equipment through the same pills and
 * sheets as the Library tab, each choice its own per opening.
 * It closes once saved; a failure says so in an alert and keeps it open.
 * Given `opener` (`hooks/exercise-picker-adds.ts`), it tells the Screen that
 * opened it which Workout Session Exercise it added, before closing, but not
 * once it was closed while the add was on its way.
 * It moves on with its Workout Session when that ends elsewhere.
 */
const ExercisePickerScreen = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();

  const { onSearchChange, search, searchBarOptions } = useHeaderSearch({
    inSheet: true,
  });

  const {
    muscleGroup,
    opener,
    replaceExerciseId: replacingId,
    workoutId: sessionId,
  } = useLocalSearchParams<{
    muscleGroup?: string;
    opener?: string;
    replaceExerciseId?: string;
    workoutId: string;
  }>();

  // Finished or deleted elsewhere: the session's screens move on, this sheet
  // included, as from the session screen.
  useEndedWorkout(sessionId);

  // Each opening starts over: the replaced Exercise's first Muscle group, or
  // none, and forgotten once closed.
  const muscleChoiceKey = useMemo(() => newMuscleChoiceKey(), []);
  useMuscleChoiceOpening(
    muscleChoiceKey,
    isMuscleGroup(muscleGroup) ? [muscleGroup] : []
  );

  // The Equipment choice starts empty every opening, Replace included: the
  // gear around the User is what they narrow by, not the Exercise they are
  // swapping out. Forgotten once closed, and never the Library tab's.
  const equipmentChoiceKey = useMemo(() => newEquipmentChoiceKey(), []);
  useEquipmentChoiceOpening(equipmentChoiceKey, []);

  // The choice sheets it opens close with the session's screens.
  useEffect(
    () =>
      holdWorkoutChoiceKeys(sessionId, [muscleChoiceKey, equipmentChoiceKey]),
    [equipmentChoiceKey, muscleChoiceKey, sessionId]
  );

  // A failed edit may still have been saved (a lost answer): read again
  // either way.
  const rereadSession = useCallback(
    (_: unknown, error: Error | null) => {
      // One that may have ended is read again at once by the save itself.
      if (!mayMeanWorkoutEnded(error)) {
        void queryClient.invalidateQueries({
          queryKey: WORKOUT_QUERY_KEY,
        });
      }
    },
    [queryClient]
  );

  const { mutateAsync: addExercise } = useCreateWorkoutExerciseMutation({
    onSettled: rereadSession,
  });

  const { mutateAsync: replaceExercise } = useReplaceWorkoutExerciseMutation({
    onSettled: rereadSession,
  });

  // Closing pops this route: never twice (a save landing after Close or a
  // swipe down, or a second tap's save), which would pop the session too.
  const left = useRef<boolean>(false);
  const saving = useRef<boolean>(false);
  // While a save is in flight neither choice sheet opens: closing on save
  // pops the top route, which must be the picker.
  const [isSaving, setIsSaving] = useState(false);
  useEffect(
    () => () => {
      left.current = true;
    },
    []
  );

  const close = useCallback(() => {
    if (left.current) {
      return;
    }

    left.current = true;
    router.back();
  }, [router]);

  const save = useCallback(
    async (exercise: ExerciseSummary) => {
      if (replacingId) {
        try {
          await replaceExercise({
            data: { exercise_slug: exercise.slug },
            exerciseId: replacingId,
          });
        } catch (error) {
          // Finished or deleted meanwhile: its screens move on, this one
          // included.
          if (await hasRefusingWorkoutEnded(queryClient, sessionId, error)) {
            return;
          }

          // The picker stays open, so the User can try again.
          Alert.alert(
            t("workout.editFailed.replaceTitle"),
            workoutEditFailureMessage(t, error)
          );

          return;
        }

        void analytics.send("Exercise Replaced", {
          exercise_slug: exercise.slug,
          workout_id: sessionId,
        });
      } else {
        let added: { id: string };

        try {
          added = await addExercise({
            data: { exercise_slug: exercise.slug },
            workoutId: sessionId,
          });
        } catch (error) {
          // Finished or deleted meanwhile: its screens move on, this one
          // included.
          if (await hasRefusingWorkoutEnded(queryClient, sessionId, error)) {
            return;
          }

          // The picker stays open, so the User can try again.
          Alert.alert(
            t("workout.editFailed.addTitle"),
            workoutEditFailureMessage(t, error)
          );

          return;
        }

        void analytics.send("Exercise Added", {
          exercise_slug: exercise.slug,
          workout_id: sessionId,
        });

        // Only while the picker is still open: closed while the add was on
        // its way, the User has moved on, and the opener stays where it is.
        if (!left.current) {
          reportExerciseAdded(opener, added.id);
        }
      }

      close();
    },
    [
      addExercise,
      close,
      opener,
      queryClient,
      replaceExercise,
      replacingId,
      sessionId,
      t,
    ]
  );

  // One save at a time, so a double tap adds the Exercise once, and none
  // once saved: a tap while the sheet slides away must not add another.
  const onExercisePress = useCallback(
    async (exercise: ExerciseSummary) => {
      if (saving.current || left.current) {
        return;
      }

      saving.current = true;
      setIsSaving(true);

      try {
        await save(exercise);
      } catch (error) {
        saving.current = false;
        setIsSaving(false);
        throw error;
      }

      saving.current = false;
      setIsSaving(false);
    },
    [save]
  );

  // The whole row picks the Exercise; VoiceOver names what tapping it does.
  const rowAccessibilityLabel = useCallback(
    ({ name }: ExerciseSummary) =>
      replacingId
        ? t("workout.picker.replaceWith", { name })
        : t("workout.picker.addExercise", { name }),
    [replacingId, t]
  );

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: searchBarOptions,
          headerTitleStyle: {
            fontFamily: "NunitoSans-Bold",
            fontWeight: "bold",
          },
          headerTransparent: true,
          title: replacingId
            ? t("workout.picker.replaceTitle")
            : t("workout.picker.addTitle"),
          unstable_headerRightItems: () => [
            {
              accessibilityLabel: t("workout.picker.close"),
              icon: {
                name: "xmark",
                type: "sfSymbol",
              },
              label: t("workout.picker.close"),
              onPress: close,
              type: "button",
            },
          ],
        }}
      />
      {/* The list is the sheet's scroll container: no ScrollView around it. */}
      <ExercisesView
        contentContainerClassName="px-md"
        equipmentChoiceKey={equipmentChoiceKey}
        muscleChoiceKey={muscleChoiceKey}
        musclesDisabled={isSaving}
        onExercisePress={(...args) => {
          void onExercisePress(...args);
        }}
        onSearchChange={onSearchChange}
        rowAccessibilityLabel={rowAccessibilityLabel}
        search={search}
        trailing={
          <ExerciseRowSymbol
            name={replacingId ? "arrow.left.arrow.right" : "plus"}
          />
        }
      />
    </>
  );
};

export default ExercisePickerScreen;
