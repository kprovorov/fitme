/**
 * A Scene's clock hold (`contract.ts`' `clockHold`): the capture clock
 * (`clock.ts`) runs until one of the app's own writes is answered, holds
 * still there, and moves on once by the Scene's seconds a moment later, so
 * what that write started (a rest's countdown) shows the same time on every
 * run. The guarded `fetch` (`runtime.tsx`) tells it each answer.
 */
import type { CaptureStartup } from "../contract";
import { advanceHeldClock, holdClock } from "./clock";

/**
 * How long after the write's answer the held clock moves on, in the device's
 * own time. The app acts on an answer as soon as it has read its body (a
 * logged set starts its rest in its save's `onSuccess`, on the held clock),
 * within milliseconds of it on the fixture server's loopback, so two seconds
 * leave that far behind even on a loaded simulator. One that didn't shows
 * the rest's whole time, which the Scene's expectation fails.
 */
export const HOLD_SETTLE_MS = 2000;

type ClockHold = NonNullable<CaptureStartup["clockHold"]>;

/** The hold waiting for its write; `null` with none, or once it's done. */
let armed: ClockHold | null = null;

/** Waits for the Scene's write, if its startup record names one. */
export const armClockHold = (hold: CaptureStartup["clockHold"]) => {
  armed = hold;
};

/** A URL's path, decoded, `null` for one that can't be read. */
const pathOf = (url: string) => {
  try {
    return decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
};

/**
 * One of the app's requests has been answered. The successful answer to the
 * Scene's write holds the clock where it stands, then moves it on once,
 * `HOLD_SETTLE_MS` later; every other answer, and that write's after the
 * first, changes nothing.
 */
export const noteAnswered = ({
  method,
  ok,
  url,
}: {
  readonly method: string;
  readonly ok: boolean;
  readonly url: string;
}) => {
  if (
    armed === null ||
    !ok ||
    method.toUpperCase() !== armed.after.method ||
    pathOf(url) !== armed.after.path
  ) {
    return;
  }

  const { advanceSeconds } = armed;
  armed = null;
  holdClock();
  setTimeout(() => advanceHeldClock(advanceSeconds * 1000), HOLD_SETTLE_MS);
};
