import type { MuscleGroup, TrainedExercise } from "@fitme/core";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import {
  ThisWeekCardTitle,
  UNAVAILABLE,
} from "~/components/home/this-week-card-title";
import { MuscleMapBack, MuscleMapFront } from "~/components/muscle-map";
import { Card } from "~/components/ui/card";
import { Text } from "~/components/ui/text";
import { shownExercise, useExerciseLookups } from "~/hooks/queries/library";
import { useStackedLayout } from "~/hooks/stacked-layout";
import { useChoiceLabels } from "~/lib/choices";
import { trainedMuscleGroupsOf } from "~/lib/muscles-trained";

export const THIS_WEEK_MUSCLES_CARD = "this-week-muscles-card";
export const THIS_WEEK_MUSCLES_SUMMARY = "this-week-muscles-summary";
export const THIS_WEEK_MUSCLES_COUNT = "this-week-muscles-count";
export const THIS_WEEK_MUSCLES_NAMES = "this-week-muscles-names";
export const THIS_WEEK_MUSCLE_MAP = "this-week-muscle-map";

/** How many Muscle groups the card names before "+N". */
const NAMED_GROUPS = 3;

/** The Muscle Map at the card's size (Figma's 140 pt tall front and back). */
const MAP_HEIGHT = 140;
const FRONT_WIDTH = 44;
const BACK_WIDTH = 46;

const NO_GROUPS: ReadonlySet<MuscleGroup> = new Set();

interface ThisWeekMusclesCardProps {
  /** This week's trained Exercises; `null` while History is unread. */
  trainedExercises: TrainedExercise[] | null;
}

/**
 * The Muscles Trained card: how many Muscle groups this week's workouts
 * worked, the first three by sets then "+N", and the Muscle Map with them
 * lit (adductors, tibialis and neck are counted and named but have no region
 * to light). With nothing trained it says so over a grey map. Unread (History,
 * or the trained Exercises' lookups, loading or failed, or none of them a
 * Library Exercise), the count is "—". The copy is one VoiceOver element, the map another, read as
 * the list of Muscle groups trained.
 */
export const ThisWeekMusclesCard = ({
  trainedExercises,
}: ThisWeekMusclesCardProps) => {
  const { t } = useTranslation();
  const labels = useChoiceLabels();
  const stacked = useStackedLayout();

  const { lookups } = useExerciseLookups(
    (trainedExercises ?? []).map(({ exercise_slug }) => exercise_slug)
  );

  const shownBySlug = Object.fromEntries(
    lookups.map((lookup) => [
      lookup.slug,
      shownExercise(
        lookup.slug,
        lookup.status === "shown" ? lookup.exercise : null
      ),
    ])
  );

  const groups =
    trainedExercises &&
    !lookups.some(({ status }) => status === "loading" || status === "failed")
      ? trainedMuscleGroupsOf(trainedExercises, shownBySlug)
      : [];

  const isEmpty = trainedExercises?.length === 0;
  // Unread: History, or the Exercises' lookups, still on their way or
  // failed, or every trained Exercise unknown to the Library.
  const trained = groups.length > 0 ? groups : null;
  const names = (trained ?? []).map(({ group }) => labels.muscleGroup(group));
  const named = names.slice(0, NAMED_GROUPS).join(", ");
  const more = names.length - NAMED_GROUPS;
  const title = t("home.thisWeek.muscles.title");

  let headline = UNAVAILABLE;
  let spokenHeadline = t("profile.totals.unavailable");
  let detail: string | null = null;
  let spokenDetail: string | null = null;

  if (isEmpty) {
    headline = t("home.thisWeek.muscles.emptyTitle");
    spokenHeadline = headline;
    detail = t("home.thisWeek.muscles.emptyMessage");
    spokenDetail = detail;
  } else if (trained) {
    headline = t("home.thisWeek.muscles.count", { count: trained.length });
    spokenHeadline = headline;
    detail =
      more > 0
        ? `${named} ${t("home.thisWeek.muscles.more", { count: more })}`
        : named;
    spokenDetail =
      more > 0
        ? `${named} ${t("home.thisWeek.muscles.moreSpoken", { count: more })}`
        : named;
  }

  const lit = trained ? new Set(trained.map(({ group }) => group)) : NO_GROUPS;

  return (
    <Card testID={THIS_WEEK_MUSCLES_CARD}>
      <View className={stacked ? "gap-sm" : "gap-sm flex-row"}>
        <View
          accessibilityLabel={[title, spokenHeadline, spokenDetail]
            .filter(Boolean)
            .join(", ")}
          accessible
          className="gap-xs flex-1 justify-between"
          testID={THIS_WEEK_MUSCLES_SUMMARY}
        >
          <View className="gap-2">
            <ThisWeekCardTitle
              icon="figure.strengthtraining.traditional"
              title={title}
            />
            <Text className="text-subhead" testID={THIS_WEEK_MUSCLES_COUNT}>
              {headline}
            </Text>
            {detail ? (
              <Text
                className="text-footnote text-muted-foreground"
                testID={THIS_WEEK_MUSCLES_NAMES}
              >
                {detail}
              </Text>
            ) : null}
          </View>
          {trained ? (
            <Text className="text-footnote text-muted-foreground">
              {t("home.thisWeek.muscles.caption")}
            </Text>
          ) : null}
        </View>
        <View
          accessibilityElementsHidden={!(trained || isEmpty)}
          accessibilityLabel={
            trained
              ? t("home.thisWeek.muscles.mapLabel", {
                  muscleGroups: names.join(", "),
                })
              : t("home.thisWeek.muscles.mapLabelEmpty")
          }
          accessibilityRole="image"
          accessible={Boolean(trained || isEmpty)}
          className="flex-row gap-1 self-center"
          importantForAccessibility={
            trained || isEmpty ? "yes" : "no-hide-descendants"
          }
          testID={THIS_WEEK_MUSCLE_MAP}
        >
          <MuscleMapFront
            groups={lit}
            height={MAP_HEIGHT}
            width={FRONT_WIDTH}
          />
          <MuscleMapBack groups={lit} height={MAP_HEIGHT} width={BACK_WIDTH} />
        </View>
      </View>
    </Card>
  );
};
