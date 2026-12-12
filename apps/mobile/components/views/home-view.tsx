import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { ThisWeekSection } from "~/components/home/this-week";
import type { ThisWeekReads } from "~/components/home/this-week";
import type { FullPlan } from "~/hooks/queries/plans";

import PlanHeader from "../plans/plan-header";
import PlanMenu from "../plans/plan-menu";
import RoutineCarousel from "../routines/routine-carousel";
import { H3 } from "../ui/typography";

interface HomeViewProps extends ThisWeekReads {
  /** The active Plan, as `GET /v1/plans/active` answers it. */
  plan: FullPlan;
}

/**
 * The active Plan's header, its Routines' carousel and This Week under it.
 * The Weekly goals (`weeklyGoals`) are read for the week's streak, which This
 * Week no longer shows.
 */
const HomeView = ({ history, plan }: HomeViewProps) => {
  const { t } = useTranslation();

  return (
    <View className="gap-sm flex flex-col items-stretch justify-center">
      <PlanHeader plan={plan} />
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
