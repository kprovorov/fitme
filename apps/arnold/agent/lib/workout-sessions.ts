/**
 * A Workout Session as Arnold's session reads answer it, with `exercises`
 * (named, with their notes) in place of its own, and the Routine it was
 * started from under `routine`, `null` once gone (ADR 0029).
 */
export const shownSession = <S extends object, E>(
  session: S,
  exercises: E
) => ({
  ...session,
  exercises,
});
