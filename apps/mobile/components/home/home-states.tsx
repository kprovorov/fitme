import { useRouter } from "expo-router";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { ExerciseUnavailable } from "~/components/exercises/exercise-unavailable";
import { CreatePlanEmptyState } from "~/components/plans/create-plan-empty-state";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";

/** The skeleton's Plan badges and Routine card thumbnails. */
const SKELETON_DAYS = ["mo", "tu", "we", "th", "fr", "sa", "su"] as const;
const SKELETON_THUMBNAILS = ["a", "b", "c", "d", "e", "f"] as const;

/**
 * With no active Plan (Figma's Workout Tab · Carousel No Active Plan): with
 * no Plans at all it says there are none; with Plans but none active it asks
 * to activate one, with Manage Plans above the Create Plan choices.
 */
export const HomeNoActivePlan = ({ hasPlans }: { hasPlans: boolean }) => {
  const { t } = useTranslation();
  const router = useRouter();
  const managePlans = useCallback(() => router.push("/plans"), [router]);

  return (
    <CreatePlanEmptyState
      message={
        hasPlans ? t("home.noActivePlan.message") : t("plans.empty.message")
      }
      testID="home-no-active-plan"
      title={hasPlans ? t("home.noActivePlan.title") : t("plans.empty.title")}
    >
      {/* The Plan menu sits above the active Plan's Routines, so with Plans
          but none active this is the way to the Plans list. */}
      {hasPlans ? (
        <Button
          fill
          label={t("home.managePlans")}
          onPress={managePlans}
          size="lg"
        />
      ) : null}
    </CreatePlanEmptyState>
  );
};

/**
 * While the Plans load: grey bars in the shape of the month heading and its
 * week strip, the Routines heading and one Routine card, read by VoiceOver as one element
 * saying it's loading.
 */
export const HomeSkeleton = () => {
  const { t } = useTranslation();

  return (
    <View
      accessibilityLabel={t("home.loading")}
      accessibilityRole="progressbar"
      accessible
      className="gap-sm"
      testID="home-loading"
    >
      <View className="gap-xs">
        <View className="bg-muted h-7 w-1/2 rounded-full" />
        <View className="py-xs flex-row justify-between">
          {SKELETON_DAYS.map((day) => (
            <View className="min-h-11 flex-1 items-center gap-1" key={day}>
              <View className="bg-muted size-8 rounded-full" />
              <View className="bg-muted h-3 w-6 rounded-full" />
            </View>
          ))}
        </View>
      </View>
      <View className="bg-muted h-7 w-1/3 rounded-full" />
      <Card>
        <View className="gap-sm">
          <View className="gap-3">
            <View className="gap-1">
              <View className="bg-muted h-6 w-1/2 rounded-full" />
              <View className="bg-muted h-4 w-2/5 rounded-full" />
            </View>
            <View className="gap-xs flex-row">
              {SKELETON_THUMBNAILS.map((thumbnail) => (
                <View
                  className="bg-muted aspect-square flex-1 rounded-lg"
                  key={thumbnail}
                />
              ))}
            </View>
          </View>
          <View className="bg-muted h-(--size-button-pill-lg) rounded-full" />
        </View>
      </Card>
    </View>
  );
};

/**
 * The Plans couldn't be read: what failed (the wait for a 429) and Try
 * Again, in the empty state's shape.
 */
export const HomeLoadError = ({
  onRetry,
  waitSeconds,
}: {
  onRetry: () => void;
  /** The seconds a rate-limited read asks to wait, `null` for any other failure. */
  waitSeconds: number | null;
}) => {
  const { t } = useTranslation();

  return (
    <ExerciseUnavailable
      action={{ label: t("common.tryAgain"), onPress: onRetry }}
      message={
        waitSeconds === null
          ? t("home.loadError.message")
          : t("common.rateLimited", { seconds: waitSeconds })
      }
      symbol="exclamationmark.triangle"
      title={t("home.loadError.title")}
    />
  );
};
