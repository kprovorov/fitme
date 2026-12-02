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
 * Puts `value` on `target` under `name`, readable but not enumerable, and
 * answers `target`.
 */
export const withTwin = <T extends object, K extends string, V>(
  target: T,
  name: K,
  value: V
): T & Record<K, V> => {
  Object.defineProperty(target, name, {
    configurable: true,
    enumerable: false,
    value,
    writable: true,
  });

  // SAFETY: defineProperty just put `value` on `target` under `name`
  return target as T & Record<K, V>;
};

/**
 * Carries the `routine` twin of a Workout Session over to `target`, a copy of
 * it made by a spread, which leaves the twin behind.
 */
export const keepRoutine = <R, T extends object>(
  source: { id: string; routine?: R },
  target: T
): T =>
  "routine" in source ? withTwin(target, "routine", source.routine) : target;
