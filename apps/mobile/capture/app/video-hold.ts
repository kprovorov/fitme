/**
 * Holds an Exercise clip at a Scene's frame (`media.videoSeconds`), the
 * capture-only video control (`./expo-video.ts`): the real player, paused,
 * seeked there with no tolerance once it can show a frame, and reported
 * `held` once a frame is drawn and its position reads back at the frame, or
 * `failed` when the clip doesn't load or the seek never lands. The runner
 * waits for that report before it takes the screenshot.
 */
import type { SeekTolerance, VideoPlayerStatus } from "expo-video";

import { HALF_FRAME_SECONDS } from "../contract";
import type { CaptureReport } from "../contract";

/** How often the hold checks the player, and how long it waits at most. */
export const HOLD_CHECK_INTERVAL_MS = 100;
export const HOLD_TIMEOUT_MS = 20_000;

/**
 * How many checks in a row must find it held before it's reported: a seek
 * reads back its target before its frame is up, and a frame drawn before the
 * seek (the clip's first) has to give way to the seeked one.
 */
export const HELD_CHECKS = 3;

type VideoReport = Extract<CaptureReport, { kind: "video" }>;

/** What the hold uses of expo-video's `VideoPlayer`. */
export interface HoldablePlayer {
  readonly addListener: ((
    event: "statusChange",
    listener: (payload: { status: VideoPlayerStatus }) => void
  ) => unknown) &
    ((
      event: "playingChange",
      listener: (payload: { isPlaying: boolean }) => void
    ) => unknown);
  currentTime: number;
  loop: boolean;
  muted: boolean;
  readonly pause: () => void;
  readonly playing: boolean;
  seekTolerance: SeekTolerance;
  readonly status: VideoPlayerStatus;
}

/** Each held player's own state: whether its view has drawn a frame. */
const holds = new WeakMap<HoldablePlayer, { rendered: boolean }>();

/** The player's view drew its first frame (`onFirstFrameRender`). */
export const markFrameRendered = (player: HoldablePlayer) => {
  const hold = holds.get(player);

  if (hold) {
    hold.rendered = true;
  }
};

interface HoldOptions {
  /** The clip's URL path on the fixture server, `null` for one off it. */
  readonly path: string | null;
  readonly report: (report: VideoReport) => void;
  /** Where to hold it. */
  readonly seconds: number;
}

/**
 * Pauses `player` and holds it at `seconds`, reporting once how that went.
 * Called from the player's setup, before it has loaded anything.
 */
export const holdClip = (
  player: HoldablePlayer,
  { path, report, seconds }: HoldOptions
) => {
  const hold = { rendered: false };
  holds.set(player, hold);

  player.seekTolerance = { toleranceAfter: 0, toleranceBefore: 0 };
  player.loop = false;
  player.muted = true;
  player.pause();

  let seeked = false;
  let finished = false;
  let ticks = 0;
  let heldFor = 0;

  const finish = (status: VideoReport["status"], at: number | null) => {
    if (finished) {
      return;
    }

    // The ticker sees it and stops.
    finished = true;
    report({
      kind: "video",
      path,
      seconds: at,
      status,
    });
  };

  const seek = () => {
    if (seeked) {
      return;
    }

    // Once: a seek on every status change could chase itself.
    seeked = true;
    player.pause();
    player.currentTime = seconds;
  };

  const check = () => {
    ticks += 1;

    const held =
      seeked &&
      hold.rendered &&
      !player.playing &&
      Math.abs(player.currentTime - seconds) <= HALF_FRAME_SECONDS;

    heldFor = held ? heldFor + 1 : 0;

    if (heldFor >= HELD_CHECKS) {
      finish("held", player.currentTime);
    } else if (ticks * HOLD_CHECK_INTERVAL_MS >= HOLD_TIMEOUT_MS) {
      finish("failed", seeked ? player.currentTime : null);
    }
  };

  if (path === null) {
    finish("failed", null);

    return;
  }

  const timer = setInterval(() => {
    try {
      check();
    } catch {
      // The player was released (its screen went away): it never held.
      finish("failed", null);
    }

    if (finished) {
      clearInterval(timer);
    }
  }, HOLD_CHECK_INTERVAL_MS);

  player.addListener("statusChange", ({ status }) => {
    if (status === "readyToPlay") {
      seek();
    } else if (status === "error") {
      finish("failed", null);
    }
  });

  // Held means held: anything starting it again is paused at once.
  player.addListener("playingChange", ({ isPlaying }) => {
    if (isPlaying) {
      player.pause();
    }
  });

  if (player.status === "readyToPlay") {
    seek();
  }
};
