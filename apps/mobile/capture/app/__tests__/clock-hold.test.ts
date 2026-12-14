import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";

import { startClockAt } from "~/capture/app/clock";
import {
  armClockHold,
  HOLD_SETTLE_MS,
  noteAnswered,
} from "~/capture/app/clock-hold";
import { CAPTURE_ORIGIN } from "~/capture/contract";

const SCENE_NOW = Date.parse("2026-12-14T09:41:00.000Z");
const SET_PATH = "/v1/workout-session-sets/set-2";

const answer = (
  overrides: Partial<Parameters<typeof noteAnswered>[0]> = {}
) => {
  noteAnswered({
    method: "PATCH",
    ok: true,
    url: `${CAPTURE_ORIGIN}${SET_PATH}`,
    ...overrides,
  });
};

beforeEach(() => {
  // The device's own clock runs on; only its timers are the test's.
  jest.useFakeTimers({ doNotFake: ["Date", "performance"] });
  startClockAt(SCENE_NOW);
  armClockHold({
    advanceSeconds: 36,
    after: { method: "PATCH", path: SET_PATH },
  });
});

afterEach(() => {
  armClockHold(null);
  jest.useRealTimers();
});

describe("the clock hold", () => {
  it("holds the clock at the Scene's write's answer, then moves it on once", () => {
    answer();
    const held = Date.now();

    jest.advanceTimersByTime(HOLD_SETTLE_MS - 1);
    expect(Date.now()).toBe(held);
    expect(Date.now()).toBe(held);

    jest.advanceTimersByTime(1);
    expect(Date.now()).toBe(held + 36_000);

    // Held there: a second answer to the same write changes nothing.
    answer();
    jest.advanceTimersByTime(HOLD_SETTLE_MS * 5);
    expect(Date.now()).toBe(held + 36_000);
  });

  it("ignores every other answer, and a failed one, letting the clock run", () => {
    answer({ method: "GET" });
    answer({ url: `${CAPTURE_ORIGIN}/v1/workout-session-sets/set-3` });
    answer({ ok: false });
    answer({ url: "not a URL" });

    // Nothing moves it on.
    const before = Date.now();
    jest.advanceTimersByTime(HOLD_SETTLE_MS);
    expect(Date.now()).toBeLessThan(before + 36_000);

    // The Scene's write still holds it, its path matched without the query.
    answer({ method: "patch", url: `${CAPTURE_ORIGIN}${SET_PATH}?x=1` });
    const held = Date.now();
    jest.advanceTimersByTime(HOLD_SETTLE_MS);
    expect(Date.now()).toBe(held + 36_000);
  });

  it("does nothing for a Scene without a hold", () => {
    armClockHold(null);
    answer();

    const before = Date.now();
    jest.advanceTimersByTime(HOLD_SETTLE_MS);
    expect(Date.now()).toBeLessThan(before + 36_000);
  });

  it("starts running again when the next Scene starts the clock", () => {
    answer();
    jest.advanceTimersByTime(HOLD_SETTLE_MS);

    startClockAt(SCENE_NOW);
    const now = Date.now();
    expect(now).toBeGreaterThanOrEqual(SCENE_NOW);
    expect(now).toBeLessThan(SCENE_NOW + 36_000);
  });
});
