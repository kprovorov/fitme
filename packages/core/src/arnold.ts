import type { AppLanguage, ArnoldModelId } from "./models";

/**
 * The cards Arnold can show in the app (ADR 0027), each by its id and the
 * one tool that draws it. A build sends the ids of the cards it can draw in
 * its client context (`cards`), and Arnold offers a card's tool only to a
 * build that lists it. Every card's tool is in `arnoldToolNames`.
 * `workout` is the `workout_session` card under its new name (ADR 0036): both
 * stay listed until the minimum version gate has cut off the builds that
 * announce `workout_session`. No build announces `workout` yet; Arnold offers
 * one that does the new name only. Before 2.11.0 the id `workout` meant a
 * Routine, now the `routine` card (ADR 0029).
 */
export const arnoldCards = [
  { id: "exercises", tool: "show_exercises" },
  { id: "routine", tool: "show_routine" },
  { id: "plan", tool: "show_plan" },
  { id: "workout_session", tool: "show_workout_session" },
  { id: "workout", tool: "show_workout" },
  { id: "profile", tool: "show_profile" },
  { id: "exercise_history", tool: "show_exercise_history" },
  { id: "weekly_goal", tool: "show_weekly_goal" },
  { id: "lifetime_totals", tool: "show_lifetime_totals" },
  { id: "plan_proposal", tool: "propose_plan" },
] as const satisfies readonly { id: string; tool: ArnoldToolName }[];

export type ArnoldCard = (typeof arnoldCards)[number];

export type ArnoldCardId = ArnoldCard["id"];

export const arnoldCardIds: readonly ArnoldCardId[] = arnoldCards.map(
  (card) => card.id
);

/**
 * Every tool name of Arnold's, the only list: the mobile status line and its
 * catalog strings are keyed by it. Each file in `apps/arnold/agent/tools` has
 * its name here: the older tools, then the cards' tools, then the reads the
 * redesign added. Four are a tool's new name, each listed after its old one
 * (ADR 0036): `get_open_workout`, `remove_set_from_workout`,
 * `set_workout_set_note` and `show_workout`; no build is offered both.
 */
export const arnoldToolNames = [
  "activate_plan",
  "get_active_plan",
  "get_exercise_guide",
  "get_open_workout_session",
  "get_open_workout",
  "get_plans",
  "get_user_profile",
  "get_workouts_history",
  "list_exercise_notes",
  "remove_set_from_workout_session",
  "remove_set_from_workout",
  "search_exercises",
  "set_exercise_note",
  "set_workout_session_set_note",
  "set_workout_set_note",
  "update_user_profile",
  "show_exercises",
  "show_routine",
  "show_plan",
  "show_workout_session",
  "show_workout",
  "show_profile",
  "show_exercise_history",
  "show_weekly_goal",
  "show_lifetime_totals",
  "propose_plan",
  "get_plan",
  "get_exercise_history",
  "get_weekly_goal",
  "get_lifetime_totals",
] as const;

export type ArnoldToolName = (typeof arnoldToolNames)[number];

export const isArnoldCardId = (value: unknown): value is ArnoldCardId =>
  arnoldCardIds.some((id) => id === value);

export const isArnoldToolName = (value: unknown): value is ArnoldToolName =>
  arnoldToolNames.some((name) => name === value);

/**
 * What a send carries as eve's client context: the picked model (none →
 * Arnold's default) and the App language, plus the cards the build can draw
 * and the device's IANA time zone. A build that sends no `cards` is an old
 * build, which is offered no card's tool.
 */
export interface ArnoldClientContext {
  cards?: readonly ArnoldCardId[];
  language: AppLanguage;
  model?: ArnoldModelId;
  timeZone?: string;
}
