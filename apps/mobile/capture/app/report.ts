/**
 * Reports to the fixture server (`POST /capture/report`) through `fetch` as
 * the app found it, before `./runtime.tsx` put its guard in place: this
 * module is first imported by the runtime, ahead of the guard.
 */
import { CAPTURE_ORIGIN, CAPTURE_PATHS } from "../contract";
import type { CaptureReport } from "../contract";

/** `fetch` as the app found it, before the runtime's guard replaced it. */
export const realFetch = globalThis.fetch;

export const report = async (value: CaptureReport) => {
  await realFetch(`${CAPTURE_ORIGIN}${CAPTURE_PATHS.report}`, {
    body: JSON.stringify(value),
    headers: { "Content-Type": "application/json" },
    method: "POST",
  });
};

/** `report`, logging a failure instead of throwing it. */
export const reportQuietly = async (value: CaptureReport) => {
  try {
    await report(value);
  } catch (error) {
    console.error("capture: couldn't report", error);
  }
};
