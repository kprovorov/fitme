import { useState } from "react";

/**
 * The error eve reports, while it still stands: never during a turn that is
 * running, and gone once the Conversation has moved on since it, an event
 * having arrived after it (an answer streaming in). eve keeps its last error
 * until the next turn starts, so one raised mid-turn would otherwise sit
 * above an answer that went on arriving (FIT-942).
 */
export const useLiveEveError = (
  error: Error | undefined,
  isRunning: boolean,
  eventCount: number
): Error | undefined => {
  // How many events the Conversation had when this error first showed up.
  const [seen, setSeen] = useState<{ error: Error; events: number } | null>(
    null
  );

  if (error !== seen?.error) {
    setSeen(error === undefined ? null : { error, events: eventCount });
  }

  // On the render that first sees an error, `seen` still holds the last
  // one (its update lands on the next render), so the count is this one's.
  const eventsAtError =
    seen !== null && seen.error === error ? seen.events : eventCount;

  return error !== undefined && !isRunning && eventCount <= eventsAtError
    ? error
    : undefined;
};
