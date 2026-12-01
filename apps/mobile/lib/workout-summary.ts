/**
 * The Workout Summary's two modes (project "Workout Summary redesign"): the
 * celebration, which only the app's own Finish opens, and the History entry,
 * every other way in (History's rows, Arnold's Workout Session card, a link,
 * a session ended elsewhere). One route; the celebration is a search param
 * no other way in sets, so it never becomes part of the route's template (the
 * screen event's name).
 */

/** The Summary's route params: the celebration is `celebrate=true`. */
export interface SummaryParams {
  celebrate?: string;
  workoutSessionId: string;
}

/** The Summary of `sessionId`, as the app's own Finish opens it. */
export const celebrationHref = (sessionId: string) =>
  ({
    params: { celebrate: "true", workoutSessionId: sessionId },
    pathname: "/workout-sessions/[workoutSessionId]/summary",
  }) as const;

/** Whether the Summary's params mark the celebration. */
export const isCelebration = ({ celebrate }: SummaryParams): boolean =>
  celebrate === "true";
