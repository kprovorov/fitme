import { useEffect, useRef } from "react";

/**
 * The Exercises the Exercise picker adds, told to the Screen that opened it
 * ("+" on the Workout Session Exercise screen's tabs), so that Screen can
 * switch to the one added. The opener passes the picker a key of its own
 * (`newPickerOpenerKey`) as the `opener` route param and listens on it; the
 * picker reports each add it saved under that key. In memory only: a key
 * nobody listens on any more (its Screen gone) hears nothing.
 */
const listeners = new Map<string, (exerciseId: string) => void>();

let lastKey = 0;

/** A key no other opening of the picker has. */
export const newPickerOpenerKey = (): string => {
  lastKey += 1;

  return `picker-opener-${lastKey}`;
};

/**
 * Tells the Screen that opened the picker under `opener` that `exerciseId`,
 * a Workout Session Exercise, was added. Nothing without an opener.
 */
export const reportExerciseAdded = (
  opener: string | undefined,
  exerciseId: string
): void => {
  if (opener) {
    listeners.get(opener)?.(exerciseId);
  }
};

/** Hears the Exercises the picker opened under `opener` adds. */
export const useExerciseAddedListener = (
  opener: string,
  listener: (exerciseId: string) => void
): void => {
  const latest = useRef(listener);

  useEffect(() => {
    latest.current = listener;
  }, [listener]);

  useEffect(() => {
    listeners.set(opener, (exerciseId) => latest.current(exerciseId));

    return () => {
      listeners.delete(opener);
    };
  }, [opener]);
};
