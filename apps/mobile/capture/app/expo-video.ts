/**
 * `expo-video` in the capture build (`metro/capture.mjs`): the real player
 * and view. With a Scene frame (`media.videoSeconds`), every clip is held
 * paused at it (`./video-hold.ts`), its view telling the hold when it has
 * drawn a frame, and the fixture server hears whether it held; a Scene with
 * no frame (`null`) lets it play as the app does.
 */
import type { VideoPlayer, VideoSource, VideoViewProps } from "expo-video";
// Not swapped: `metro/capture.mjs` leaves this directory's own imports alone.
import {
  useVideoPlayer as useRealVideoPlayer,
  VideoView as RealVideoView,
} from "expo-video";
import { createElement } from "react";
import type { Ref } from "react";
import { z } from "zod";

import { CAPTURE_ORIGIN } from "../contract";
import { reportQuietly } from "./report";
import { captureStartup } from "./startup";
import { holdClip, markFrameRendered, markViewReady } from "./video-hold";

export * from "expo-video";

/** A video source's URI, as `useVideoPlayer` takes it. */
const sourceUriSchema = z
  .union([
    z.string(),
    z.object({ uri: z.string() }).transform((source) => source.uri),
  ])
  .optional()
  .catch(() => undefined);

/** The fixture server's path of a clip, or `null` for one off it. */
export const capturePathOfVideo = (source: VideoSource): string | null => {
  const uri = sourceUriSchema.parse(source);

  if (uri === undefined) {
    return null;
  }

  try {
    const url = new URL(uri);

    return url.origin === CAPTURE_ORIGIN ? url.pathname : null;
  } catch {
    return null;
  }
};

export const useVideoPlayer = (
  source: VideoSource,
  setup?: (player: VideoPlayer) => void
): VideoPlayer => {
  const seconds = captureStartup()?.media.videoSeconds ?? null;

  // ClipPlayer keys the player by URL. In a held Scene, attach its native
  // view before loading the local file so the first frame can't beat the
  // view's observer. A Scene without a hold keeps the usual autoplay.
  return useRealVideoPlayer(seconds === null ? source : null, (player) => {
    setup?.(player);

    if (seconds !== null) {
      holdClip(player, {
        load: () => player.replaceAsync(source),
        path: capturePathOfVideo(source),
        report: (report) => {
          void reportQuietly(report);
        },
        seconds,
      });
    }
  });
};

type CaptureVideoViewProps = VideoViewProps & {
  readonly ref?: Ref<RealVideoView>;
};

/** The real view, telling a held clip when it has drawn its first frame. */
export const VideoView = ({
  onFirstFrameRender,
  onLayout,
  ...props
}: CaptureVideoViewProps) =>
  createElement(RealVideoView, {
    ...props,
    onLayout: (event) => {
      if (props.player) {
        markViewReady(props.player);
      }

      onLayout?.(event);
    },
    onFirstFrameRender: () => {
      if (props.player) {
        markFrameRendered(props.player);
      }

      onFirstFrameRender?.();
    },
  });

/**
 * The real view's statics (`isPictureInPictureSupported`), copied as they
 * are, as `./image-view.tsx` copies the image view's.
 */
const {
  length: _length,
  name: _name,
  prototype: _prototype,
  ...statics
} = Object.getOwnPropertyDescriptors(RealVideoView);

Object.defineProperties(VideoView, statics);
