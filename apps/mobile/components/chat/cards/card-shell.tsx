import { rateLimitedFor } from "@fitme/api-client";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Text } from "~/components/ui/text";
import { cn } from "~/lib/utils";

/** Where a reference card stands (ADR 0027): each card has these four. */
export type ArnoldCardState =
  | { status: "loading" }
  | { status: "shown" }
  | { status: "gone" }
  | {
      error: Error;
      isRetrying: boolean;
      onRetry: () => void;
      status: "failed";
    };

export const ARNOLD_CARD_LOADING = "arnold-card-loading";
export const ARNOLD_CARD_GONE = "arnold-card-gone";
export const ARNOLD_CARD_FAILED = "arnold-card-failed";

/** A skeleton bar where a line of text goes (`bg-muted`, as Figma draws it). */
export const SkeletonBar = ({ className }: { className: string }) => (
  <View className={cn("bg-muted rounded-full", className)} />
);

interface ArnoldCardShellProps {
  /** The card as it is now, drawn once its thing is read. */
  children: ReactNode;
  /** The failed state's title ("Couldn't load this Exercise"). */
  failedTitle: string;
  /** What the gone state says ("This Exercise isn't available anymore."). */
  goneMessage: string;
  /** What VoiceOver reads for the whole skeleton, as one element. */
  loadingLabel: string;
  /** The skeleton the card's Figma frame draws, in the loaded layout's shape. */
  skeleton: ReactNode;
  /** Whether the skeleton runs to the card's edges (a list of rows). */
  skeletonPadding?: "default" | "none";
  state: ArnoldCardState;
}

/**
 * The shell every reference card is drawn in (ADR 0027), on the design
 * system's `Card`: the skeleton while its thing loads (one element to
 * VoiceOver), the card itself once read, a muted line saying the thing is
 * gone (no link), or what failed with Try Again (a 429 its wait).
 */
export const ArnoldCardShell = ({
  children,
  failedTitle,
  goneMessage,
  loadingLabel,
  skeleton,
  skeletonPadding = "default",
  state,
}: ArnoldCardShellProps) => {
  const { t } = useTranslation();

  switch (state.status) {
    case "shown": {
      return children;
    }

    case "loading": {
      return (
        <Card
          accessibilityLabel={loadingLabel}
          accessibilityRole="progressbar"
          accessible
          padding={skeletonPadding}
          testID={ARNOLD_CARD_LOADING}
        >
          {skeleton}
        </Card>
      );
    }

    case "gone": {
      return (
        <Card testID={ARNOLD_CARD_GONE}>
          <Text className="text-body text-muted-foreground">{goneMessage}</Text>
        </Card>
      );
    }

    case "failed": {
      const seconds = rateLimitedFor(state.error);
      const handleRetry = state.onRetry;

      return (
        <Card testID={ARNOLD_CARD_FAILED}>
          <View className="gap-sm">
            <View className="gap-xs">
              <Text className="text-body-emphasized">{failedTitle}</Text>
              <Text className="text-footnote text-muted-foreground">
                {seconds === null
                  ? t("exercise.checkConnection")
                  : t("common.rateLimited", { seconds })}
              </Text>
            </View>
            <Button
              isLoading={state.isRetrying}
              label={t("common.tryAgain")}
              onPress={handleRetry}
              size="lg"
              variant="secondary"
            />
          </View>
        </Card>
      );
    }

    default: {
      return null;
    }
  }
};
