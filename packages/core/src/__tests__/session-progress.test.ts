import { describe, expect, it } from "vitest";

import { formatElapsed } from "../formatters";
import {
  countLoggedSets,
  exerciseProgress,
  sessionVolume,
} from "../workout-sessions";

const set = (
  order: number,
  reps_completed: number | null,
  weight_completed: number | null = null
) => ({ order, reps_completed, weight_completed });

describe("exercise progress", () => {
  it("is done when every set is logged", () => {
    expect(exerciseProgress([set(1, 10), set(2, 0)])).toStrictEqual({
      logged: 2,
      state: "done",
      total: 2,
    });
  });

  it("is in progress when some sets are logged", () => {
    expect(exerciseProgress([set(1, 10), set(2, null)]).state).toBe(
      "in-progress"
    );
  });

  it("is todo when nothing is logged, or there are no sets", () => {
    expect(exerciseProgress([set(1, null)]).state).toBe("todo");
    expect(exerciseProgress([]).state).toBe("todo");
  });
});

describe("logged set counts", () => {
  it("counts logged sets across exercises, zero reps included", () => {
    expect(
      countLoggedSets({
        exercises: [{ sets: [set(1, 0), set(2, null)] }, { sets: [set(1, 8)] }],
      })
    ).toBe(2);
  });
});

describe("session volume", () => {
  it("sums weight × reps of logged sets", () => {
    expect(
      sessionVolume([
        { sets: [set(1, 10, 60), set(2, 8, 62.5)] },
        { sets: [set(1, 12, 17.5), set(2, null, 20)] },
      ])
    ).toBe(1310);
  });

  it("counts sets without a weight as zero", () => {
    expect(sessionVolume([{ sets: [set(1, 15, null)] }])).toBe(0);
  });
});

describe("elapsed time formatting", () => {
  it("formats minutes and seconds, adding hours past an hour", () => {
    expect(formatElapsed(42 * 60_000 + 17_000)).toBe("42:17");
    expect(formatElapsed(65_000)).toBe("1:05");
    expect(formatElapsed(3_852_000)).toBe("1:04:12");
  });

  it("reads negative durations as zero", () => {
    expect(formatElapsed(-5000)).toBe("0:00");
  });
});
