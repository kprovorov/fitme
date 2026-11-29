import { z } from "zod";

export const EXERCISE_CARD = "arnold-exercise-card";
export const EXERCISE_LIST_CARD = "arnold-exercise-list-card";

/** What `show_exercises` answers: the Exercises' own slugs, in Arnold's order. */
const ShownExercises = z.object({ exercise_slugs: z.array(z.string()) });

/**
 * The slugs a `show_exercises` result names, in the order Arnold gave, or
 * none when the result isn't one (a malformed result draws no card).
 */
export const shownExerciseSlugs = (result: unknown): string[] => {
  const parsed = ShownExercises.safeParse(result);

  return parsed.success ? parsed.data.exercise_slugs : [];
};
