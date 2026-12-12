import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { ThisWeekSection } from "~/components/home/this-week";
import type { ThisWeekReads } from "~/components/home/this-week";
import { WeekStrip } from "~/components/home/week-strip";
import { SymbolImage } from "~/components/symbol-image";
import type { FullPlan } from "~/hooks/queries/plans";

import RoutineCarousel from "../routines/routine-carousel";
import { Text } from "../ui/text";
import { H3 } from "../ui/typography";

/** The "Routines ›" heading, the button opening My Plans. */
export const HOME_ROUTINES_HEADING = "home-routines-heading";

interface HomeViewProps extends ThisWeekReads {
  /** The active Plan, as `GET /v1/plans/active` answers it. */
  plan: FullPlan;
}

/**
 * The Workout tab with an active Plan: the month and its week strip with the
 * Weekly streak (`weeklyGoals`), the "Routines ›" heading opening My Plans
 * (where Create Plan is too), the Plan's Routines' carousel, and This Week
 * under it.
 */
const HomeView = ({ history, plan, weeklyGoals }: HomeViewProps) => {
  const { t } = useTranslation();
  const router = useRouter();

  return (
    <View className="gap-sm flex flex-col items-stretch justify-center">
      <WeekStrip history={history} weeklyGoals={weeklyGoals} />
      <View className="gap-sm flex flex-col items-stretch justify-center">
        {/* One button, Figma's title with its chevron: the word stays on one
            line, shrinking to fit at the largest text sizes rather than
            breaking mid-word, and the chevron keeps its size after it. */}
        <Pressable
          accessibilityHint={t("home.routinesOpenHint")}
          accessibilityLabel={t("home.routines")}
          accessibilityRole="button"
          accessible
          className="flex-row items-center gap-1 self-start active:opacity-80"
          hitSlop={8}
          onPress={() => router.push("/plans")}
          testID={HOME_ROUTINES_HEADING}
        >
          <Text
            adjustsFontSizeToFit
            className="text-title-2-emphasized text-foreground shrink"
            numberOfLines={1}
          >
            {t("home.routines")}
          </Text>
          <SymbolImage
            className="text-title-2 text-muted-foreground shrink-0"
            name="chevron.right"
          />
        </Pressable>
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
