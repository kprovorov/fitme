import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Card } from "~/components/ui/card";
import { DropdownMenu } from "~/components/ui/dropdown-menu";
import { shownExercise } from "~/hooks/queries/library";
import type { ShownExercise } from "~/hooks/queries/library";
import type {
  WorkoutSession,
  WorkoutSessionExercise,
} from "~/hooks/queries/workout-sessions";

import ExerciseCardHeader, { OpenChevron } from "./exercise-card-header";
import WorkoutSessionExerciseSetsTableView from "./workout-session-exercise-sets-table-view";

interface WorkoutSessionExerciseCardProps {
  /** The Exercise as resolved by `useExercises`. */
  exercise: ShownExercise | undefined;
  onDelete?: () => void;
  onReplace?: () => void;
  planId: string | null;
  /** A finished session: no sets can be added. */
  readOnly: boolean;
  routineId: string | null;
  sessionId: string;
  /** The unit its Workout Session's weights are in. */
  weightUnit: WorkoutSession["weight_unit"];
  workoutSessionExercise: WorkoutSessionExercise;
}

/** How many lines of a set's note a card shows (Figma's truncated SetNote). */
const CARD_NOTE_LINES = 2;

/**
 * An exercise of a workout session: its header (opening the exercise's
 * screen) above its sets, logged right here.
 */
const WorkoutSessionExerciseCard = ({
  exercise: resolved,
  workoutSessionExercise,
  onDelete,
  onReplace,
  planId,
  readOnly,
  weightUnit,
  routineId,
  sessionId,
}: WorkoutSessionExerciseCardProps) => {
  const { t } = useTranslation();
  const router = useRouter();

  const exercise =
    resolved ?? shownExercise(workoutSessionExercise.exercise_slug, null);

  // The exercise screen lives under the session's plan and routine.
  const canOpen = !!(planId && routineId);

  const handlePress = () => {
    router.push(
      `/plans/${planId}/routines/${routineId}/sessions/${sessionId}/exercises/${workoutSessionExercise.id}`
    );
  };

  const menuItems = [
    ...(onReplace
      ? [
          {
            label: t("workoutSession.exercise.replace"),
            onPress: onReplace,
            systemImage: "arrow.triangle.2.circlepath" as const,
          },
        ]
      : []),
    ...(onDelete
      ? [
          {
            destructive: true,
            label: t("workoutSession.exercise.remove"),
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
          accessibilityHint={t("workoutSession.exercise.openHint")}
          exercise={exercise}
          onPress={canOpen ? handlePress : undefined}
          trailing={
            menuItems.length > 0 ? (
              <DropdownMenu
                accessibilityLabel={t("workoutSession.exercise.moreOptions", {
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
        <WorkoutSessionExerciseSetsTableView
          exerciseId={workoutSessionExercise.id}
          exerciseName={exercise.name}
          noteLines={CARD_NOTE_LINES}
          previousSets={workoutSessionExercise.previous_sets}
          readOnly={readOnly}
          sessionId={sessionId}
          weightUnit={weightUnit}
          workoutSessionExerciseSets={workoutSessionExercise.sets}
        />
      </View>
    </Card>
  );
};

export default WorkoutSessionExerciseCard;
