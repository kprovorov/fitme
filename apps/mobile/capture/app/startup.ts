import type { CaptureStartup } from "../contract";

let startup: CaptureStartup | null = null;

/** The Scene's startup record, once `CaptureGate` has started it. */
export const captureStartup = (): CaptureStartup | null => startup;

/** Records the Scene `CaptureGate` started, for the other capture modules. */
export const setCaptureStartup = (scene: CaptureStartup) => {
  startup = scene;
};
