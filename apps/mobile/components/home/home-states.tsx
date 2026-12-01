import { useRouter } from "expo-router";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { ExerciseUnavailable } from "~/components/exercises/exercise-unavailable";
import { CreatePlanChoices } from "~/components/plans/create-plan-choices";
import { SymbolImage } from "~/components/symbol-image";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Large, Muted } from "~/components/ui/typography";
import { CREATE_PLAN_NAMING_STEP } from "~/lib/plan-draft";

/** The empty state's symbol, standing alone over its title. */
const EMPTY_SYMBOL_SIZE = 48;

/** The skeleton's Plan badges and Workout card thumbnails. */
const SKELETON_BADGES = ["frequency", "goal", "place"] as const;
const SKELETON_THUMBNAILS = ["a", "b", "c", "d", "e", "f"] as const;

/**
 * With no active Plan (Figma's Workout Tab · Carousel No Active Plan): the
 * dumbbell, what's missing, and the two Create Plan choices. With no Plans at
 * all it says there are none; with Plans but none active it asks to activate
 * one, with Manage Plans above the choices.
 */
export const HomeNoActivePlan = ({ hasPlans }: { hasPlans: boolean }) => {
  const { t } = useTranslation();
  const router = useRouter();

  const buildByHand = useCallback(() => {
    router.push({
      params: { step: CREATE_PLAN_NAMING_STEP },
      pathname: "/plans/create",
    });
  }, [router]);

  const openPlanner = useCallback(() => router.push("/planner"), [router]);
  const managePlans = useCallback(() => router.push("/plans"), [router]);

  return (
    <View className="gap-md flex-1 justify-center" testID="home-no-active-plan">
      <View className="gap-sm items-center">
        <SymbolImage
          className="text-muted-foreground"
          name="dumbbell"
          size={EMPTY_SYMBOL_SIZE}
        />
        <View className="gap-xs items-center">
          <Large className="text-center">
            {hasPlans ? t("home.noActivePlan.title") : t("plans.empty.title")}
          </Large>
          <Muted className="text-center">
            {hasPlans
              ? t("home.noActivePlan.message")
              : t("plans.empty.message")}
          </Muted>
        </View>
      </View>
      {/* The Plan menu sits above the active Plan's Workouts, so with Plans
          but none active this is the way to the Plans list. */}
      {hasPlans ? (
        <Button
          fill
          label={t("home.managePlans")}
          onPress={managePlans}
          size="lg"
        />
      ) : null}
      <View className="gap-4">
        <CreatePlanChoices
          onBuildByHand={buildByHand}
          onOpenPlanner={openPlanner}
        />
      </View>
    </View>
  );
};

/**
 * While the Plans load: grey bars in the shape of the Plan header, the
 * Workouts heading and one Workout card, read by VoiceOver as one element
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
      <View className="gap-xs py-sm">
        <View className="bg-muted h-8 w-3/5 rounded-full" />
        <View className="gap-x-sm flex-row">
          {SKELETON_BADGES.map((badge) => (
            <View className="bg-muted h-6 w-1/5 rounded-full" key={badge} />
          ))}
        </View>
        <View className="bg-muted h-5 w-4/5 rounded-full" />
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
