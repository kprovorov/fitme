import { ExerciseCard } from "./exercise-card";
import { ExerciseHistoryCard } from "./exercise-history-card";
import { LifetimeTotalsCard } from "./lifetime-totals-card";
import { PlanCard } from "./plan-card";
import { PlanProposalCard } from "./plan-proposal-card";
import { ProfileCard } from "./profile-card";
import { RoutineCard } from "./routine-card";
import type { ArnoldCardRegistry } from "./types";
import { WeeklyGoalCard } from "./weekly-goal-card";
import { WorkoutSessionCard } from "./workout-session-card";

export type { ArnoldCardProps, ArnoldCardRegistry } from "./types";

/**
 * The cards this build draws, by their tool's name: the shared list's cards
 * (`@fitme/core`'s `arnoldCards`), each card's ticket adding its one line
 * here in that list's order, then the saved-only ones.
 */
export const arnoldCardRegistry: ArnoldCardRegistry = {
  show_exercises: { announced: true, Card: ExerciseCard },
  show_routine: { announced: true, Card: RoutineCard },
  show_plan: { announced: true, Card: PlanCard },
  show_workout_session: { announced: true, Card: WorkoutSessionCard },
  show_profile: { announced: true, Card: ProfileCard },
  show_exercise_history: { announced: true, Card: ExerciseHistoryCard },
  show_weekly_goal: { announced: true, Card: WeeklyGoalCard },
  show_lifetime_totals: { announced: true, Card: LifetimeTotalsCard },
  propose_plan: {
    announced: true,
    Card: PlanProposalCard,
    drawnWhile: "held",
  },
  // The Routine card under its old name (ADR 0029): never announced, drawn
  // for a result a Conversation saved before the app announced `routine`. The
  // shared list's `workout` card, which has the same tool name, is a Workout's
  // (ADR 0036), which this build doesn't draw or announce yet.
  show_workout: { announced: false, Card: RoutineCard },
};
