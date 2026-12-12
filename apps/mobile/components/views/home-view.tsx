import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { ThisWeekSection } from "~/components/home/this-week";
import type { ThisWeekReads } from "~/components/home/this-week";
import { WeekStrip } from "~/components/home/week-strip";
import type { FullPlan } from "~/hooks/queries/plans";

import PlanMenu from "../plans/plan-menu";
import RoutineCarousel from "../routines/routine-carousel";
import { H3 } from "../ui/typography";

interface HomeViewProps extends ThisWeekReads {
  /** The active Plan, as `GET /v1/plans/active` answers it. */
  plan: FullPlan;
}

/**
 * The Workout tab with an active Plan: the month and its week strip with the
 * Weekly streak (`weeklyGoals`), the Plan's Routines' carousel, and This Week
 * under it.
 */
const HomeView = ({ history, plan, weeklyGoals }: HomeViewProps) => {
  const { t } = useTranslation();

  return (
    <View className="gap-sm flex flex-col items-stretch justify-center">
      <WeekStrip history={history} weeklyGoals={weeklyGoals} />
      <View className="gap-sm flex flex-col items-stretch justify-center">
        {/* Wraps at large text sizes, so the sliders button drops under the
            heading; a word wider than the screen shrinks to fit its line
            rather than breaking mid-word. */}
        <View className="flex-row flex-wrap items-center">
          <H3 adjustsFontSizeToFit className="shrink" numberOfLines={1}>
            {t("home.routines")}
          </H3>
          {/* The row is Figma's 34 pt (the ghost circle's height); the
              button keeps its 44 pt tap target over it. */}
          <View className="-my-1.25 ml-auto">
            <PlanMenu />
          </View>
        </View>
        {plan.routines.length > 0 ? (
          <RoutineCarousel plan={plan} />
        ) : (
          <H3 className="text-center">{t("home.allSet")}</H3>
        )}
      </View>
      <ThisWeekSection history={history} />
    </View>
  );
};

export default HomeView;
