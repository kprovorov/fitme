import { formatCount } from "@fitme/i18n";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { SymbolImage } from "~/components/symbol-image";
import { Badge } from "~/components/ui/badge";
import { Card } from "~/components/ui/card";
import { Text } from "~/components/ui/text";
import { planMenuAccessibility } from "~/hooks/plan-actions";
import type { PlanMenuAction } from "~/hooks/plan-actions";
import type { PlanSummary } from "~/hooks/queries/plans";
import { useI18n } from "~/lib/i18n";

import { PlanActionsMenu } from "./plan-actions-menu";
import { PlanMeta, usePlanMetaItems } from "./plan-meta";

/** What the hero card draws of a Plan, summary or in full alike. */
export type PlanHero = Pick<
  PlanSummary,
  | "description"
  | "experience_level"
  | "frequency"
  | "goal"
  | "is_active"
  | "name"
  | "place"
> & { routines: { id: string; name: string }[] };

/**
 * How VoiceOver reads a Plan's hero card, as one sentence: its name, "Active
 * plan" while it is, its description, details, Routine count and Routines.
 */
export const usePlanHeroLabel = (plan: PlanHero): string => {
  const { t } = useTranslation();
  const i18n = useI18n();
  const meta = usePlanMetaItems(plan);

  return [
    plan.name,
    plan.is_active ? t("plans.activePlan") : "",
    plan.description?.trim() ?? "",
    ...meta.map((item) => item.label),
    formatCount(i18n, "routines", plan.routines.length),
    ...plan.routines.map((routine) => routine.name),
  ]
    .filter(Boolean)
    .join(", ");
};

/**
 * A Plan as the hero card draws it (Figma's Plans Redesign · Content, and
 * Arnold's `Card / Plan`): the lime Active badge while it's active, the name
 * (two lines at most) with a chevron, the description (two lines at most,
 * left out when empty), its details, its Routine count and a wrapping chip
 * per Routine.
 */
export const PlanHeroCard = ({ plan }: { plan: PlanHero }) => {
  const { t } = useTranslation();
  const i18n = useI18n();
  const meta = usePlanMetaItems(plan);

  const description = plan.description?.trim() ?? "";
  const routineCount = formatCount(i18n, "routines", plan.routines.length);

  return (
    <Card padding="none">
      <View className="gap-4 p-6">
        <View className="items-start gap-2">
          {plan.is_active ? (
            <Badge icon="checkmark.circle.fill">
              <Text>{t("plans.active")}</Text>
            </Badge>
          ) : null}
          <View className="flex-row items-center gap-2 self-stretch">
            <Text
              className="text-title-2-emphasized text-foreground flex-1"
              numberOfLines={2}
            >
              {plan.name}
            </Text>
            <SymbolImage
              className="text-body text-muted-foreground shrink-0"
              name="chevron.right"
            />
          </View>
        </View>
        {description ? (
          <Text className="text-body text-muted-foreground" numberOfLines={2}>
            {description}
          </Text>
        ) : null}
        <PlanMeta className="gap-x-2 gap-y-1" items={meta} />
        <View className="gap-2">
          <Text className="text-footnote text-muted-foreground">
            {routineCount}
          </Text>
          {plan.routines.length > 0 ? (
            <View className="flex-row flex-wrap gap-2">
              {plan.routines.map((routine) => (
                <Badge
                  className="max-w-full"
                  key={routine.id}
                  variant="secondary"
                >
                  <Text className="shrink" numberOfLines={1}>
                    {routine.name}
                  </Text>
                </Badge>
              ))}
            </View>
          ) : null}
        </View>
      </View>
    </Card>
  );
};

/**
 * The active Plan at the top of My Plans: the hero card as one button
 * opening the Plan, read by VoiceOver as one sentence; a long press (or
 * VoiceOver's actions) offers `actions`.
 */
export const ActivePlanCard = ({
  actions,
  onPress,
  plan,
}: {
  actions: PlanMenuAction[];
  onPress: () => void;
  plan: PlanSummary;
}) => {
  // My Plans heads its list with this card only for the active Plan.
  const hero = { ...plan, is_active: true };
  const spoken = usePlanHeroLabel(hero);

  return (
    <PlanActionsMenu actions={actions} testID="active-plan-menu">
      <Pressable
        {...planMenuAccessibility(actions)}
        accessibilityLabel={spoken}
        accessibilityRole="button"
        className="active:opacity-80"
        onPress={onPress}
        testID="active-plan-card"
      >
        <PlanHeroCard plan={hero} />
      </Pressable>
    </PlanActionsMenu>
  );
};
