/**
 * The services' Routine names (ADR 0029). Until their contract they answer
 * each Routine-named key (`routines`, `routine`, `routinesAdded`, …) beside
 * the old Workout one, as a twin no spread sees, typed optional; after it,
 * the Routine-named key alone. Arnold reads the new name by its name and
 * never falls back to the old one.
 */

/** A Routine-named key the services always answer: missing is a bug. */
export const routineName = <T>(value: T | undefined, name: string): T => {
  if (value === undefined) {
    throw new Error(`The services answered no \`${name}\``);
  }

  return value;
};

/**
 * A services answer without the old name of a key Arnold answers under its
 * Routine name, so a spread of it never carries the old one to the model.
 * Once the services stop answering the old key there is nothing to drop.
 */
export const withoutOldName = <T extends object, K extends string>(
  answer: T,
  oldName: K
): Omit<T, K> => {
  // SAFETY: the old key is only read to be dropped, whatever it holds; every
  // other key keeps its own type
  const { [oldName]: _oldName, ...fields } = answer as T &
    Readonly<Partial<Record<K, string>>>;

  return fields;
};
