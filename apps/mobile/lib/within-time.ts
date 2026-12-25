/**
 * What `answer` resolves to, or `fallback` once `ms` have passed without it:
 * for a store or an SDK that may never answer, so no screen waits on it for
 * good. A late answer is dropped; `answer` handles its own failures.
 */
export const withinTime = async <T>(
  answer: Promise<T>,
  ms: number,
  fallback: T
): Promise<T> => {
  const { promise: tooLong, resolve } = Promise.withResolvers<T>();
  const timer = setTimeout(resolve, ms, fallback);

  try {
    return await Promise.race([answer, tooLong]);
  } finally {
    clearTimeout(timer);
  }
};
