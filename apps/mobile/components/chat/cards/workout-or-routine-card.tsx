import { RoutineCard } from "~/components/chat/cards/routine-card";
import { shownRoutineIds } from "~/components/chat/cards/routine-card-result";
import type { ArnoldCardProps } from "~/components/chat/cards/types";
import { WorkoutSessionCard } from "~/components/chat/cards/workout-session-card";

/**
 * What a `show_workout` result draws, by which of its two meanings it has
 * (ADR 0036). One carrying a `plan_id` was saved before 2.11.0, when the name
 * showed a Routine (ADR 0029), so it's the Routine card; one without is a
 * Workout's. The Workout card itself refuses a `workout_id` beside a
 * `plan_id`, so an old result the Routine card can't read draws nothing rather
 * than a broken Workout.
 */
export const WorkoutOrRoutineCard = (props: ArnoldCardProps) =>
  shownRoutineIds(props.result) ? (
    <RoutineCard {...props} />
  ) : (
    <WorkoutSessionCard {...props} />
  );
