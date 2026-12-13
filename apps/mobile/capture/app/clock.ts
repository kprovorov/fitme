/**
 * The capture build's clock: `new Date()` and `Date.now()` read as if the
 * device started at a Scene's instant, then run on in real time, so a rest
 * timer still counts down while the date, the week and "today" are the
 * Scene's. Every caller of `Date.now()` sees the shift, the app's libraries
 * included; `setTimeout`, `performance.now()` and native animations keep
 * the device's own clock. It starts before the app renders, so no date the
 * app keeps predates it (one that did would fail `instanceof Date`).
 */
const RealDate = Date;

/** What `new Date(…)` takes: nothing, one value, or a date's parts. */
type DateArguments =
  | []
  | [value: number | string | Date]
  | [
      year: number,
      monthIndex: number,
      date?: number,
      hours?: number,
      minutes?: number,
      seconds?: number,
      ms?: number,
    ];

export const startClockAt = (instant: number) => {
  const offset = instant - RealDate.now();
  const now = () => RealDate.now() + offset;

  /** `new Date()` is now on the Scene's clock; any other date is as given. */
  class CaptureDate extends RealDate {
    constructor(...args: DateArguments) {
      if (args.length === 0) {
        super(now());
      } else {
        // SAFETY: `args` is one of `Date`'s own argument lists, forwarded as
        // it came; TypeScript can't pick an overload for a union of tuples.
        super(...(args as [number]));
      }
    }

    static override now() {
      return now();
    }
  }

  // SAFETY: a class has every member of `Date` but its call form (`Date()`,
  // the time as text), which nothing the app runs calls.
  globalThis.Date = CaptureDate as DateConstructor;
};
