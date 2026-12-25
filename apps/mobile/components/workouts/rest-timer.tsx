import { formatElapsed } from "@fitme/core";
import * as Haptics from "expo-haptics";
import { useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { AccessibilityInfo, View } from "react-native";
import type { LayoutChangeEvent } from "react-native";
import Animated, {
  FadeIn,
  FadeInDown,
  FadeOut,
  FadeOutDown,
  useReducedMotion,
} from "react-native-reanimated";
import { ScopedVariables } from "uniwind";

import { Button } from "~/components/ui/button";
import { Text } from "~/components/ui/text";
import { useNow } from "~/hooks/use-now";

export interface Rest {
  /** Seconds the rest was started with, for the progress bar. */
  duration: number;
  endsAt: number;
  /** The set just logged, so the next one is told from the sets shown. */
  loggedSetId: string;
  /**
   * Started between two sets of one Exercise, so it names the next set of
   * the Exercise on screen; one started by an Exercise's last set reads just
   * "Rest", whichever Exercise is on screen.
   */
  namesNextSet: boolean;
}

interface RestTimerProps {
  bottomInset: number;
  /** The shown number of the set to do next, `null` with none left. */
  nextSetNumber: number | null;
  onAdjust: (seconds: number) => void;
  onEnd: () => void;
  /** Reports the timer's height, so the content can scroll clear of it. */
  onLayout?: (event: LayoutChangeEvent) => void;
  rest: Rest;
}

const ADJUST_STEP_SECONDS = 15;

const ENTER_MS = 200;
const EXIT_MS = 150;

/**
 * A countdown floating above the sets after one is logged: adds or removes 15
 * seconds, skips, and taps the phone when the rest is over.
 */
const RestTimer = ({
  bottomInset,
  nextSetNumber,
  onAdjust,
  onEnd,
  onLayout,
  rest,
}: RestTimerProps) => {
  const { t } = useTranslation();
  // Reduced motion keeps the fade and drops the slide.
  const reduceMotion = useReducedMotion();
  const entering = (reduceMotion ? FadeIn : FadeInDown).duration(ENTER_MS);
  const exiting = (reduceMotion ? FadeOut : FadeOutDown).duration(EXIT_MS);

  const lessRest = useCallback(
    () => onAdjust(-ADJUST_STEP_SECONDS),
    [onAdjust]
  );

  const moreRest = useCallback(() => onAdjust(ADJUST_STEP_SECONDS), [onAdjust]);
  const now = useNow(true, 250);
  const remaining = Math.max(0, rest.endsAt - now);
  const isOver = remaining === 0;

  useEffect(() => {
    if (isOver) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      AccessibilityInfo.announceForAccessibility(t("sets.rest.over"));
      onEnd();
    }
  }, [isOver, onEnd, t]);

  // Rounded up, so the clock reads 0:00 only when the rest is over.
  const clock = formatElapsed(Math.ceil(remaining / 1000) * 1000);
  const fraction = Math.min(1, remaining / (rest.duration * 1000));

  return (
    <ScopedVariables
      variables={{
        "--rest-bottom": bottomInset + 8,
        "--rest-progress": `${fraction * 100}%`,
      }}
    >
      <Animated.View
        className="inset-x-sm absolute bottom-(--rest-bottom)"
        entering={entering}
        exiting={exiting}
        onLayout={onLayout}
      >
        <View className="border-border border-continuous bg-secondary overflow-hidden rounded-3xl border">
          <View className="bg-foreground/10 h-0.5">
            <View className="bg-primary h-0.5 w-full origin-left scale-x-(--rest-progress)" />
          </View>
          <View className="flex-row flex-wrap items-center gap-2 py-2.5 pr-3 pl-5">
            <View
              accessibilityLabel={t("sets.rest.left", { clock })}
              accessibilityLiveRegion="polite"
              accessible
              className="min-w-24 flex-1"
            >
              <Text className="text-footnote" variant="muted">
                {nextSetNumber === null
                  ? t("sets.rest.title")
                  : t("sets.rest.thenSet", { order: nextSetNumber })}
              </Text>
              <Text className="text-mono-title-2-semibold">{clock}</Text>
            </View>
            <Button
              accessibilityLabel={t("sets.rest.less", {
                count: ADJUST_STEP_SECONDS,
              })}
              fill={false}
              label={`−${ADJUST_STEP_SECONDS}`}
              onPress={lessRest}
              variant="secondary"
            />
            <Button
              accessibilityLabel={t("sets.rest.more", {
                count: ADJUST_STEP_SECONDS,
              })}
              fill={false}
              label={`+${ADJUST_STEP_SECONDS}`}
              onPress={moreRest}
              variant="secondary"
            />
            <Button
              accessibilityLabel={t("sets.rest.skipRest")}
              fill={false}
              label={t("sets.rest.skip")}
              onPress={onEnd}
              variant="secondary"
            />
          </View>
        </View>
      </Animated.View>
    </ScopedVariables>
  );
};

export default RestTimer;
