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
import WorkoutExerciseCard from "./workout-exercise-card";

interface WorkoutViewProps {
  workoutId: string;
  workout: Workout;
}

interface ExercisePickerParams {
  muscleGroup?: string;
  replaceExerciseId: string;
  workoutId: string;
}

const WorkoutView = ({ workout, workoutId }: WorkoutViewProps) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const shownBySlug = useExercises(
    workout.exercises.map(({ exercise_slug }) => exercise_slug)
  );

  const router = useRouter();

  // A failed edit may still have been saved (a lost answer): read again
  // either way.
  const rereadWorkout = useCallback(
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
    onSettled: rereadWorkout,
  });

  const openPicker = useCallback(() => {
    router.push({
      params: { workoutId },
      pathname: "/workouts/[workoutId]/exercise-picker",
    });
  }, [router, workoutId]);

  const handleDeleteExercise = async (exerciseId: string) => {
    try {
      await deleteExercise({
        exerciseId,
      });
    } catch (error) {
      // Finished or deleted meanwhile: its screens move on instead.
      if (await hasRefusingWorkoutEnded(queryClient, workoutId, error)) {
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
      workout_id: workoutId,
    });
  };

  const handleReplaceExercise = (exerciseId: string) => {
    const exercise = workout.exercises.find((e) => e.id === exerciseId);

    const muscleGroup = exercise
      ? shownBySlug[exercise.exercise_slug]?.muscle_groups[0]
      : undefined;

    const params: ExercisePickerParams = {
      replaceExerciseId: exerciseId,
      workoutId,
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
      {workout.exercises
        .toSorted((a, b) => a.order - b.order)
        .map((exercise) => (
          <WorkoutExerciseCard
            exercise={shownBySlug[exercise.exercise_slug]}
            key={exercise.id}
            onDelete={
              workout.finished_at
                ? undefined
                : () => {
                    void handleDeleteExercise(exercise.id);
                  }
            }
            onReplace={
              workout.finished_at
                ? undefined
                : () => handleReplaceExercise(exercise.id)
            }
            planId={workout.plan?.id ?? null}
            readOnly={!!workout.finished_at}
            routineId={workout.routine?.id ?? null}
            workoutId={workout.id}
            weightUnit={workout.weight_unit}
            workoutExercise={exercise}
          />
        ))}
      {!workout.finished_at && (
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

export default WorkoutView;
