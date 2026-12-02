/**
 * The Routine names beside the old Workout ones (ADR 0029's expand step).
 *
 * An answer carries each Routine-named key (`routines`, `routine`,
 * `routineName`, `routines*` counts) beside the old one it twins, with the
 * same value, as a property that isn't enumerable: read by its name it's
 * there, but a spread, `JSON.stringify` or a strict equality sees the answer
 * exactly as before, so no caller's output or test changes until it reads the
 * new name itself. The contract of ADR 0029 makes the new key the only one,
 * as an ordinary property.
 */

/**
 * Puts each of `twins` on `target` under its name, readable but not
 * enumerable, and answers `target`.
 */
export const withTwins = <T extends object, W extends Record<string, unknown>>(
  target: T,
  twins: W
): T & W => {
  for (const [name, value] of Object.entries(twins)) {
    Object.defineProperty(target, name, {
      configurable: true,
      enumerable: false,
      value,
      writable: true,
    });
  }

  // SAFETY: the loop just put every one of `twins` on `target`
  return target as T & W;
};

/** `withTwins` with one twin. */
export const withTwin = <T extends object, K extends string, V>(
  target: T,
  name: K,
  value: V
): T & Record<K, V> =>
  // SAFETY: a computed key widens to `string`; the object holds `name` alone
  withTwins(target, { [name]: value } as Record<K, V>);

/**
 * Carries the `routine` twin of a Workout Session over to `target`, a copy of
 * it made by a spread, which leaves the twin behind. `source` is typed with
 * its `id` only so the generic Workout Session types it's given share a key
 * with it (a type of optional keys alone refuses them).
 */
export const keepRoutine = <R, T extends object>(
  source: { id: string; routine?: R },
  target: T
): T =>
  "routine" in source ? withTwin(target, "routine", source.routine) : target;

/**
 * A write's input under whichever of its two names it came (ADR 0029):
 * `undefined` for neither. Both at once is a caller's mistake the Public API
 * refuses before it gets here, so it throws rather than guess, before the
 * write has read or written anything.
 */
export const eitherName = <T>(
  current: T | undefined,
  old: T | undefined,
  /** What it takes under which names, for the error. */
  takes: string
): T | undefined => {
  if (current !== undefined && old !== undefined) {
    throw new Error(`${takes}, not both`);
  }

  return current ?? old;
};
