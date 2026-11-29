import { ExerciseCard } from "./exercise-card";
import { ExerciseHistoryCard } from "./exercise-history-card";
import { LifetimeTotalsCard } from "./lifetime-totals-card";
import { PlanCard } from "./plan-card";
import { PlanProposalCard } from "./plan-proposal-card";
import { ProfileCard } from "./profile-card";
import type { ArnoldCardRegistry } from "./types";
import { WeeklyGoalCard } from "./weekly-goal-card";
import { WorkoutCard } from "./workout-card";
import { WorkoutSessionCard } from "./workout-session-card";

export type {
  ArnoldCardEntry,
  ArnoldCardProps,
  ArnoldCardRegistry,
} from "./types";

/**
 * The cards this build draws, by their show tool's name (`@fitme/core`'s
 * `arnoldCards`), read only while the Arnold redesign flag is on. Each card's
 * ticket adds its one line here, in `arnoldCards`' order.
 */
export const arnoldCardRegistry: ArnoldCardRegistry = {
  show_exercises: { announced: true, Card: ExerciseCard },
  show_workout: { announced: true, Card: WorkoutCard },
  show_plan: { announced: true, Card: PlanCard },
  show_workout_session: { announced: true, Card: WorkoutSessionCard },
  show_profile: { announced: true, Card: ProfileCard },
  show_exercise_history: { announced: true, Card: ExerciseHistoryCard },
  show_weekly_goal: { announced: true, Card: WeeklyGoalCard },
  show_lifetime_totals: { announced: true, Card: LifetimeTotalsCard },
  // Not announced until a save landing live refreshes the Plan screens
  // (FIT-933), so Arnold never offers a real User the tool before the flow
  // is complete
  propose_plan: {
    announced: false,
    Card: PlanProposalCard,
    drawnWhile: "held",
  },
};
