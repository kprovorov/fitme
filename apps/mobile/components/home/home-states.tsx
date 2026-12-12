import { useRouter } from "expo-router";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { ExerciseUnavailable } from "~/components/exercises/exercise-unavailable";
import { CreatePlanEmptyState } from "~/components/plans/create-plan-empty-state";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { cn } from "~/lib/utils";

/** The skeleton's week strip days, Monday to Sunday. */
const SKELETON_DAYS = ["mo", "tu", "we", "th", "fr", "sa", "su"] as const;

/** The rows of the Routine card's 2×2 thumbnail grid, two slots each. */
const SKELETON_THUMBNAIL_ROWS = [
  ["a", "b"],
  ["c", "d"],
] as const;

/** The Routine card's Muscle group badges, uneven like real names. */
const SKELETON_MUSCLE_BADGES = ["w-1/5", "w-1/3", "w-1/4"] as const;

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
      {/* The "Routines ›" heading opens My Plans only over an active Plan's
          Routines, so with Plans but none active this is the way there. */}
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
 * While the Plans load: grey shapes in the layout of the Workout tab (the
 * iOS Figma file's Home): the month heading, the week strip's seven days,
 * the Routines heading and one Routine card with its 2×2 thumbnail grid,
 * name and Muscle group badges, read by VoiceOver as one element saying
 * it's loading.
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
          <View className="gap-sm flex-row">
            <View className="gap-xs">
              {SKELETON_THUMBNAIL_ROWS.map((row) => (
                <View className="gap-xs flex-row" key={row.join(",")}>
                  {row.map((thumbnail) => (
                    <View
                      className="bg-muted size-12.5 rounded-lg"
                      key={thumbnail}
                    />
                  ))}
                </View>
              ))}
            </View>
            <View className="gap-xs flex-1">
              <View className="bg-muted h-6 w-4/5 rounded-full" />
              <View className="bg-muted h-5 w-3/5 rounded-full" />
              <View className="gap-xs flex-row">
                {SKELETON_MUSCLE_BADGES.map((width) => (
                  <View
                    className={cn("bg-muted h-5.5 rounded-full", width)}
                    key={width}
                  />
                ))}
              </View>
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
