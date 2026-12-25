import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Card } from "~/components/ui/card";
import { DropdownMenu } from "~/components/ui/dropdown-menu";
import { shownExercise } from "~/hooks/queries/library";
import type { ShownExercise } from "~/hooks/queries/library";
import type { Workout, WorkoutExercise } from "~/hooks/queries/workouts";

import ExerciseCardHeader, { OpenChevron } from "./exercise-card-header";
import WorkoutExerciseSetsTableView from "./workout-exercise-sets-table-view";

interface WorkoutExerciseCardProps {
  /** The Exercise as resolved by `useExercises`. */
  exercise: ShownExercise | undefined;
  onDelete?: () => void;
  onReplace?: () => void;
  planId: string | null;
  /** A finished Workout: no sets can be added. */
  readOnly: boolean;
  routineId: string | null;
  workoutId: string;
  /** The unit its Workout's weights are in. */
  weightUnit: Workout["weight_unit"];
  workoutExercise: WorkoutExercise;
}

/** How many lines of a set's note a card shows (Figma's truncated SetNote). */
const CARD_NOTE_LINES = 2;

/**
 * An exercise of a Workout: its header (opening the exercise's
 * screen) above its sets, logged right here.
 */
const WorkoutExerciseCard = ({
  exercise: resolved,
  workoutExercise,
  onDelete,
  onReplace,
  planId,
  readOnly,
  weightUnit,
  routineId,
  workoutId,
}: WorkoutExerciseCardProps) => {
  const { t } = useTranslation();
  const router = useRouter();

  const exercise =
    resolved ?? shownExercise(workoutExercise.exercise_slug, null);

  // The exercise screen lives under the Workout's plan and routine.
  const canOpen = !!(planId && routineId);

  const handlePress = () => {
    router.push(
      `/plans/${planId}/routines/${routineId}/workouts/${workoutId}/exercises/${workoutExercise.id}`
    );
  };

  const menuItems = [
    ...(onReplace
      ? [
          {
            label: t("workout.exercise.replace"),
            onPress: onReplace,
            systemImage: "arrow.triangle.2.circlepath" as const,
          },
        ]
      : []),
    ...(onDelete
      ? [
          {
            destructive: true,
            label: t("workout.exercise.remove"),
            onPress: onDelete,
            systemImage: "trash" as const,
          },
        ]
      : []),
  ];

  return (
    <Card>
      <View className="gap-sm">
        <ExerciseCardHeader
          accessibilityHint={t("workout.exercise.openHint")}
          exercise={exercise}
          onPress={canOpen ? handlePress : undefined}
          trailing={
            menuItems.length > 0 ? (
              <DropdownMenu
                accessibilityLabel={t("workout.exercise.moreOptions", {
                  name: exercise.name,
                })}
                items={menuItems}
                systemImage="ellipsis"
              />
            ) : (
              canOpen && <OpenChevron />
            )
          }
        />
        <WorkoutExerciseSetsTableView
          exerciseId={workoutExercise.id}
          exerciseName={exercise.name}
          noteLines={CARD_NOTE_LINES}
          previousSets={workoutExercise.previous_sets}
          readOnly={readOnly}
          workoutId={workoutId}
          weightUnit={weightUnit}
          workoutExerciseSets={workoutExercise.sets}
        />
      </View>
    </Card>
  );
};

export default WorkoutExerciseCard;
