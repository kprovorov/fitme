/**
 * `expo-image` in the capture build (`metro/capture.mjs`): the real package,
 * but for `Image`, which also tells the fixture server when an image from it
 * is drawn on screen or fails to load (`./image-view.tsx`).
 */
// Not swapped: `metro/capture.mjs` leaves this directory's own imports alone.
export * from "expo-image";

export { CaptureImage as Image } from "./image-view";
