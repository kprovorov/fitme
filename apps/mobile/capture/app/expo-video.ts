/**
 * `expo-video` in the capture build (`metro/capture.mjs`): the real player,
 * held paused at the Scene's frame (`media.videoSeconds`) once it can show
 * one, so a clip shows the same picture on every run. A Scene with no frame
 * (`null`) lets it play as the app does.
 */
import type { VideoPlayer, VideoSource } from "expo-video";
// Not swapped: `metro/capture.mjs` leaves this directory's own imports alone.
import { useVideoPlayer as useRealVideoPlayer } from "expo-video";

import { captureStartup } from "./startup";

export * from "expo-video";

const holdFrame = (player: VideoPlayer, seconds: number) => {
  player.loop = false;
  player.pause();
  player.currentTime = seconds;
};

export const useVideoPlayer = (
  source: VideoSource,
  setup?: (player: VideoPlayer) => void
): VideoPlayer =>
  useRealVideoPlayer(source, (player) => {
    setup?.(player);

    const seconds = captureStartup()?.media.videoSeconds ?? null;

    if (seconds === null) {
      return;
    }

    holdFrame(player, seconds);
    // A frame can only be shown once the clip has loaded.
    player.addListener("statusChange", ({ status }) => {
      if (status === "readyToPlay") {
        holdFrame(player, seconds);
      }
    });
  });
