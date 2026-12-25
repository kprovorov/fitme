import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { Alert, View } from "react-native";

import { useExercises } from "~/hooks/queries/library";
import { useDeleteWorkoutExerciseMutation } from "~/hooks/queries/workout-exercises";
import { WORKOUT_QUERY_KEY } from "~/hooks/queries/workouts";
import type { Workout } from "~/hooks/queries/workouts";
import {
  hasRefusingWorkoutEnded,
  mayMeanWorkoutEnded,
} from "~/hooks/refused-workout-write";
import { analytics } from "~/lib/analytics";
import { workoutEditFailureMessage } from "~/lib/workout-edit-failure";

import { Button } from "../ui/button";
import WorkoutSessionExerciseCard from "./workout-session-exercise-card";

interface WorkoutSessionViewProps {
  sessionId: string;
  workoutSession: Workout;
}

interface ExercisePickerParams {
  muscleGroup?: string;
  replaceExerciseId: string;
  workoutId: string;
}

const WorkoutSessionView = ({
  workoutSession,
  sessionId,
}: WorkoutSessionViewProps) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const shownBySlug = useExercises(
    workoutSession.exercises.map(({ exercise_slug }) => exercise_slug)
  );

  const router = useRouter();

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

  const { mutateAsync: deleteExercise } = useDeleteWorkoutExerciseMutation({
    onSettled: rereadSession,
  });

  const openPicker = useCallback(() => {
    router.push({
      params: { workoutId: sessionId },
      pathname: "/workouts/[workoutId]/exercise-picker",
    });
  }, [router, sessionId]);

  const handleDeleteExercise = async (exerciseId: string) => {
    try {
      await deleteExercise({
        exerciseId,
      });
    } catch (error) {
      // Finished or deleted meanwhile: its screens move on instead.
      if (await hasRefusingWorkoutEnded(queryClient, sessionId, error)) {
        return;
      }

      Alert.alert(
        t("workout.editFailed.removeTitle"),
        workoutEditFailureMessage(t, error)
      );

      return;
    }

    void analytics.send("Exercise Deleted", {
      exercise_id: exerciseId,
      workout_id: sessionId,
    });
  };

  const handleReplaceExercise = (exerciseId: string) => {
    const exercise = workoutSession.exercises.find((e) => e.id === exerciseId);

    const muscleGroup = exercise
      ? shownBySlug[exercise.exercise_slug]?.muscle_groups[0]
      : undefined;

    const params: ExercisePickerParams = {
      replaceExerciseId: exerciseId,
      workoutId: sessionId,
    };

    if (muscleGroup) {
      params.muscleGroup = muscleGroup;
    }

    router.push({
      params: { ...params },
      pathname: "/workouts/[workoutId]/exercise-picker",
    });
  };

  return (
    <View className="gap-sm flex flex-col items-stretch justify-stretch">
      {workoutSession.exercises
        .toSorted((a, b) => a.order - b.order)
        .map((exercise) => (
          <WorkoutSessionExerciseCard
            exercise={shownBySlug[exercise.exercise_slug]}
            key={exercise.id}
            onDelete={
              workoutSession.finished_at
                ? undefined
                : () => {
                    void handleDeleteExercise(exercise.id);
                  }
            }
            onReplace={
              workoutSession.finished_at
                ? undefined
                : () => handleReplaceExercise(exercise.id)
            }
            planId={workoutSession.plan?.id ?? null}
            readOnly={!!workoutSession.finished_at}
            routineId={workoutSession.routine?.id ?? null}
            sessionId={workoutSession.id}
            weightUnit={workoutSession.weight_unit}
            workoutSessionExercise={exercise}
          />
        ))}
      {!workoutSession.finished_at && (
        <Button
          icon="plus"
          label={t("workout.addExercise")}
          onPress={openPicker}
          size="lg"
          variant="secondary"
        />
      )}
    </View>
  );
};

export default WorkoutSessionView;
