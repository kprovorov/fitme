import type { CaptureScene } from "../scene";
import { smokeScene } from "./smoke";

/**
 * Every Scene the fixture server can start, by id: a new Scene is a module
 * of its own under `scenes/`, added here at its place in the order.
 */
export const captureScenes: ReadonlyMap<string, CaptureScene> = new Map(
  [smokeScene].map((scene) => [scene.id, scene])
);
