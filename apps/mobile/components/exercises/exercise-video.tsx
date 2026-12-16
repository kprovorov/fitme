import { useEvent, useEventListener } from "expo";
import { useVideoPlayer, VideoView } from "expo-video";
import type { VideoPlayer } from "expo-video";
import { useEffect } from "react";
import { AppState, useWindowDimensions, View } from "react-native";
import { withUniwind } from "uniwind";

import { SymbolImage } from "~/components/symbol-image";
import { cn } from "~/lib/utils";

const StyledVideoView = withUniwind(VideoView);

/** The clips' aspect ratio, which the box around one keeps. */
export const CLIP_ASPECT_RATIO = 4 / 3;

export const EXERCISE_VIDEO = "exercise-video";
export const EXERCISE_VIDEO_PLACEHOLDER = "exercise-video-placeholder";

/** The placeholder's dumbbell, as a share of the window's width. */
const SYMBOL_SCALE = 0.15;

interface ExerciseVideoProps {
  /** The box's own classes, such as another aspect ratio (4:3 otherwise). */
  className?: string;
  /** The Exercise's `video_url`. */
  url: string;
}

/**
 * In place of a clip that can't load (offline, a bad URL): a `secondary` tile
 * with a dumbbell, as an Exercise's thumbnail falls back to, rather than the
 * player's own white box. Decoration, hidden from VoiceOver.
 */
const ClipPlaceholder = ({ className }: { className?: string }) => {
  const { width } = useWindowDimensions();

  return (
    <View
      aria-hidden
      className={cn(
        "bg-secondary aspect-4/3 w-full items-center justify-center",
        className
      )}
      importantForAccessibility="no-hide-descendants"
      testID={EXERCISE_VIDEO_PLACEHOLDER}
    >
      <SymbolImage
        className="text-muted-foreground"
        name="dumbbell.fill"
        size={Math.round(width * SYMBOL_SCALE)}
      />
    </View>
  );
};

/**
 * Keeps a clip playing: expo-video pauses every player when the app goes to
 * the background and never starts it again (on both platforms), and a player
 * iOS reloads on the way back (its decoder released meanwhile) comes back
 * paused too. So the clip plays again whenever the app is active again, and
 * whenever the player is ready while it is.
 */
const useKeepPlaying = (player: VideoPlayer) => {
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        player.play();
      }
    });

    return () => subscription.remove();
  }, [player]);

  useEventListener(player, "statusChange", ({ status }) => {
    if (status === "readyToPlay" && AppState.currentState === "active") {
      player.play();
    }
  });
};

/** One clip's player; a new URL gets a new one, its status starting over. */
const ClipPlayer = ({ className, url }: ExerciseVideoProps) => {
  const player = useVideoPlayer(url, (videoPlayer) => {
    videoPlayer.loop = true;
    videoPlayer.play();
    videoPlayer.muted = true;
    videoPlayer.audioMixingMode = "mixWithOthers";
  });

  const { status } = useEvent(player, "statusChange", {
    status: player.status,
  });

  useKeepPlaying(player);

  if (status === "error") {
    return <ClipPlaceholder className={className} />;
  }

  // The clips are shot on white, so the space they load into is near-white
  // too rather than flashing dark first
  return (
    <StyledVideoView
      className={cn("bg-foreground aspect-4/3 w-full", className)}
      contentFit="cover"
      nativeControls={false}
      player={player}
      testID={EXERCISE_VIDEO}
    />
  );
};

/**
 * The Exercise's clip: muted, looping, playing on its own, with no controls,
 * and playing again after the app comes back from the background. One that
 * fails to load shows the placeholder instead.
 */
const ExerciseVideo = ({ className, url }: ExerciseVideoProps) => (
  <ClipPlayer className={className} key={url} url={url} />
);

export default ExerciseVideo;
