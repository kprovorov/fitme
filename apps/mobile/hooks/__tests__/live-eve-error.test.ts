import { describe, expect, it } from "@jest/globals";
import { renderHook } from "@testing-library/react-native";

import { useLiveEveError } from "~/hooks/live-eve-error";

interface Props {
  error: Error | undefined;
  eventCount: number;
  isRunning: boolean;
}

const render = async (initialProps: Props) =>
  await renderHook(
    ({ error, eventCount, isRunning }: Props) =>
      useLiveEveError(error, isRunning, eventCount),
    { initialProps }
  );

describe("useLiveEveError", () => {
  const failure = new Error("The turn failed.");

  it("answers the error eve reports once no turn runs", async () => {
    const { result } = await render({
      error: failure,
      eventCount: 3,
      isRunning: false,
    });

    expect(result.current).toBe(failure);
  });

  it("answers nothing while a turn runs", async () => {
    const { result } = await render({
      error: failure,
      eventCount: 3,
      isRunning: true,
    });

    expect(result.current).toBeUndefined();
  });

  it("drops the error once an event has arrived since it, and keeps it dropped", async () => {
    const { rerender, result } = await render({
      error: failure,
      eventCount: 3,
      isRunning: false,
    });

    await rerender({ error: failure, eventCount: 4, isRunning: true });
    expect(result.current).toBeUndefined();

    await rerender({ error: failure, eventCount: 6, isRunning: false });
    expect(result.current).toBeUndefined();
  });

  it("answers a new error even after an earlier one was dropped", async () => {
    const { rerender, result } = await render({
      error: failure,
      eventCount: 3,
      isRunning: false,
    });

    await rerender({ error: failure, eventCount: 5, isRunning: false });

    const next = new Error("Couldn't reach Arnold.");
    await rerender({ error: next, eventCount: 5, isRunning: false });

    expect(result.current).toBe(next);
  });

  it("answers nothing without an error", async () => {
    const { result } = await render({
      error: undefined,
      eventCount: 0,
      isRunning: false,
    });

    expect(result.current).toBeUndefined();
  });
});
