import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import {
  ArnoldCardShell,
  SkeletonBar,
} from "~/components/chat/cards/card-shell";
import type { ArnoldCardState } from "~/components/chat/cards/card-shell";
import {
  PLAN_CARD,
  shownPlanId,
} from "~/components/chat/cards/plan-card-result";
import type { ArnoldCardProps } from "~/components/chat/cards/types";
import {
  PlanHeroCard,
  usePlanHeroLabel,
} from "~/components/plans/active-plan-card";
import type { FullPlan } from "~/hooks/queries/plans";
import { usePlanQuery } from "~/hooks/queries/plans";

/** The skeleton's Workout chips, one per slot. */
const SKELETON_CHIPS = ["a", "b", "c", "d"];

/** The skeleton, in the hero card's shape. */
const PlanSkeleton = () => (
  <View className="gap-4 p-2">
    <View className="gap-2">
      <SkeletonBar className="h-4 w-2/5" />
      <SkeletonBar className="h-5 w-3/5" />
    </View>
    <SkeletonBar className="h-3 w-4/5" />
    <View className="gap-2">
      <SkeletonBar className="h-3 w-1/4" />
      <View className="flex-row gap-2">
        {SKELETON_CHIPS.map((key) => (
          <SkeletonBar className="h-5 w-16" key={key} />
        ))}
      </View>
    </View>
  </View>
);

/** The Plan as it is now: the hero card, one button opening its screen. */
const PlanCardBody = ({ plan }: { plan: FullPlan }) => {
  const router = useRouter();
  const spoken = usePlanHeroLabel(plan);

  return (
    <Pressable
      accessibilityLabel={spoken}
      accessibilityRole="button"
      className="active:opacity-80"
      onPress={() => router.push(`/plans/${plan.id}`)}
      testID={PLAN_CARD}
    >
      <PlanHeroCard plan={plan} />
    </Pressable>
  );
};

/**
 * Arnold's Plan card (ADR 0027), drawn from a `show_plan` result: the Plan as
 * it is now, read through its query with the id Arnold answered, so a renamed
 * or activated one shows as it is and a deleted one (or one no longer the
 * User's) says so. Tapping it opens the Plan's screen; it has no buttons.
 */
export const PlanCard = ({ result }: ArnoldCardProps) => {
  const { t } = useTranslation();
  const planId = shownPlanId(result);

  const {
    data: plan,
    error,
    isFetching,
    refetch,
  } = usePlanQuery({
    enabled: planId !== null,
    variables: { id: planId ?? "" },
  });

  if (!planId) {
    return null;
  }

  const state = ((): ArnoldCardState => {
    if (plan === undefined) {
      return error
        ? {
            error,
            isRetrying: isFetching,
            onRetry: () => {
              void refetch();
            },
            status: "failed",
          }
        : { status: "loading" };
    }

    return plan ? { status: "shown" } : { status: "gone" };
  })();

  return (
    <ArnoldCardShell
      failedTitle={t("arnold.cards.plan.failed")}
      goneMessage={t("arnold.cards.plan.gone")}
      loadingLabel={t("plans.loadingPlan")}
      skeleton={<PlanSkeleton />}
      state={state}
    >
      {plan ? <PlanCardBody plan={plan} /> : null}
    </ArnoldCardShell>
  );
};
