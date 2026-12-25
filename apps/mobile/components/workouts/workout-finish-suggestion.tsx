import { useIsFocused } from "expo-router";
import { useEffect } from "react";

import { useFinishWorkout } from "~/hooks/finish-workout";
import { useFinishWorkoutSuggestion } from "~/hooks/finish-workout-suggestion";

import { FinishWorkoutSuggestionDialog } from "./finish-workout-suggestion-dialog";

interface WorkoutFinishSuggestionProps {
  /** Whether the Workout has been finished; a finished one is never suggested. */
  isFinished: boolean;
  /** How many screens this one sits above the Workout screen; see `useFinishWorkout`. */
  screensAboveWorkout?: number;
  workoutId: string;
}

/**
 * Suggests finishing the Workout once its final set is saved. Mount it on
 * every screen of a Workout: it watches the Workout while mounted,
 * and only the focused screen shows the suggestion, so it appears wherever
 * the user is and only once. Finish behaves like the header's Finish button;
 * Keep Training and dismissing just close it and leave the Workout active.
 */
export const WorkoutFinishSuggestion = ({
  isFinished,
  screensAboveWorkout,
  workoutId,
}: WorkoutFinishSuggestionProps) => {
  const { dismiss, isSuggested } = useFinishWorkoutSuggestion(workoutId);

  const { finish, isFinishing } = useFinishWorkout(workoutId, {
    screensAboveWorkout,
  });

  const isFocused = useIsFocused();

  // Finished some other way meanwhile: drop the suggestion for good.
  useEffect(() => {
    if (isFinished && isSuggested) {
      dismiss();
    }
  }, [dismiss, isFinished, isSuggested]);

  return (
    <FinishWorkoutSuggestionDialog
      isFinishing={isFinishing}
      onFinish={finish}
      onKeepTraining={dismiss}
      open={isSuggested && isFocused && !isFinished}
    />
  );
};
