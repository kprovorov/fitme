import type { MuscleGroup } from "@fitme/core";
import { loggedExercises, muscleGroups } from "@fitme/core";
import {
  formatCount,
  formatDate,
  formatNumber,
  formatVolume,
  formatWorkoutDuration,
  spokenVolume,
} from "@fitme/i18n";
import { Fragment, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { MuscleMapBack, MuscleMapFront } from "~/components/muscle-map";
import { Card } from "~/components/ui/card";
import { Separator } from "~/components/ui/separator";
import { Text } from "~/components/ui/text";
import SummaryHero from "~/components/workout-sessions/summary-hero";
import type { SummaryHeroTone } from "~/components/workout-sessions/summary-hero";
import SummaryNextWorkout from "~/components/workout-sessions/summary-next-workout";
import SummaryRecords from "~/components/workout-sessions/summary-records";
import SummaryThisWeek from "~/components/workout-sessions/summary-this-week";
import { shownExercise, useExercises } from "~/hooks/queries/library";
import type { WorkoutSession } from "~/hooks/queries/workout-sessions";
import { useStackedLayout } from "~/hooks/stacked-layout";
import { useChoiceLabels } from "~/lib/choices";
import { useI18n } from "~/lib/i18n";
import { sessionPersonalRecords } from "~/lib/personal-records";

import WorkoutSessionSummaryExerciseRow from "./workout-session-summary-exercise-row";
import WorkoutSessionSummaryStat from "./workout-session-summary-stat";

export const SUMMARY_STATS_CARD = "summary-stats-card";
export const SUMMARY_MUSCLE_MAP = "summary-muscle-map";

/** The Muscle Map at Figma's size in the Stats card (2189:27068). */
const MAP_HEIGHT = 230;
const FRONT_WIDTH = 73;
const BACK_WIDTH = 76;

/**
 * The History entry's hero, or the celebration's: muted ("Workout Finished")
 * once nothing was logged.
 */
const heroTone = (
  isCelebration: boolean,
  isNothingLogged: boolean
): SummaryHeroTone => {
  if (!isCelebration) {
    return "history";
  }

  return isNothingLogged ? "finished" : "celebration";
};

interface WorkoutSessionSummaryViewProps {
  /** Opened by the app's own Finish: the celebration, else the History entry. */
  isCelebration: boolean;
  workoutSession: WorkoutSession;
}

/**
 * The Workout Summary's content: its hero, then the Personal records the
 * session earned ("New Records" in the celebration, "Records" otherwise),
 * the Stats card (Duration,
 * Volume, Exercises and Sets beside the Muscle Map, lit for the logged
 * Exercises' primary Muscle groups and read as one element naming them) and
 * the Exercises card (a row per logged Exercise), or one card saying nothing
 * was logged. The celebration ends with This Week and the Next row, logged
 * or not. At the accessibility text sizes the map sits under the stats.
 */
const WorkoutSessionSummaryView = ({
  isCelebration,
  workoutSession,
}: WorkoutSessionSummaryViewProps) => {
  const i18n = useI18n();
  const { t } = useTranslation();
  const labels = useChoiceLabels();
  const stacked = useStackedLayout();
  // Weights are in the session's own unit, the User's when it was read.
  const weightUnit = workoutSession.weight_unit;

  // Skipped exercises (no set logged) don't count toward the summary.
  const exercises = useMemo(
    () =>
      loggedExercises(workoutSession.exercises).toSorted(
        (a, b) => a.order - b.order
      ),
    [workoutSession.exercises]
  );

  // The Personal records the session earned (ADR 0015), from its own read,
  // so they draw with the rest of the screen: the same rows History's
  // summaries carry. A first result is the baseline, so a first-ever session
  // earns none.
  const records = sessionPersonalRecords(workoutSession);

  const shownBySlug = useExercises([
    ...new Set([
      ...exercises.map(({ exercise_slug }) => exercise_slug),
      ...records.map(({ exercise_slug }) => exercise_slug),
    ]),
  ]);

  const shownName = (slug: string) =>
    (shownBySlug[slug] ?? shownExercise(slug, null)).name;

  const personalRecordFor = (slug: string) =>
    records.find(({ exercise_slug }) => exercise_slug === slug) ?? null;

  // The primary Muscle groups the logged Exercises trained: the map lights
  // each, and VoiceOver names them in core's order.
  const lit = new Set<MuscleGroup>(
    exercises.flatMap(
      ({ exercise_slug }) => shownBySlug[exercise_slug]?.muscle_groups ?? []
    )
  );

  const volume = exercises.reduce(
    (exerciseTotal, exercise) =>
      exerciseTotal +
      exercise.sets.reduce(
        (setTotal, set) =>
          setTotal + (set.weight_completed ?? 0) * (set.reps_completed ?? 0),
        0
      ),
    0
  );

  const setsLogged = exercises.reduce(
    (total, exercise) =>
      total + exercise.sets.filter((set) => set.reps_completed !== null).length,
    0
  );

  const isNothingLogged = exercises.length === 0;

  // The celebration's This Week and Next row, under the rest, with or
  // without anything logged; the History entry never shows them. Each waits
  // only on its own reads.
  const thisWeek = isCelebration ? (
    <View className="gap-3">
      <SummaryThisWeek sessionId={workoutSession.id} />
      <SummaryNextWorkout />
    </View>
  ) : null;

  const hero = (
    <SummaryHero
      date={formatDate(
        i18n,
        new Date(workoutSession.started_at),
        "weekdayDayMonthYear"
      )}
      tone={heroTone(isCelebration, isNothingLogged)}
      workoutName={workoutSession.routine?.name ?? t("history.untitledWorkout")}
    />
  );

  if (isNothingLogged) {
    return (
      <View className="gap-lg w-full">
        {hero}
        <Card className="mx-sm" variant="ghost">
          <Text className="text-body text-muted-foreground text-center">
            {t("workoutSummary.nothingLogged")}
          </Text>
        </Card>
        {thisWeek}
      </View>
    );
  }

  const trained = muscleGroups.filter((group) => lit.has(group));

  return (
    <View className="gap-lg w-full">
      {hero}

      <SummaryRecords
        exerciseName={shownName}
        isCelebration={isCelebration}
        records={records}
        weightUnit={weightUnit}
      />

      <Card className="mx-sm" testID={SUMMARY_STATS_CARD}>
        <View className={stacked ? "gap-sm" : "flex-row items-start gap-3"}>
          <View className={stacked ? "gap-sm" : "gap-sm flex-1"}>
            <WorkoutSessionSummaryStat
              icon="clock"
              spokenValue={
                workoutSession.finished_at
                  ? undefined
                  : t("profile.totals.unavailable")
              }
              title={t("workoutSession.stats.duration")}
              value={
                workoutSession.finished_at
                  ? formatWorkoutDuration(
                      i18n,
                      workoutSession.started_at,
                      workoutSession.finished_at
                    )
                  : "—"
              }
            />
            <WorkoutSessionSummaryStat
              icon="scalemass.fill"
              spokenValue={spokenVolume(i18n, volume, weightUnit)}
              title={t("workoutSession.stats.volume")}
              value={formatVolume(i18n, volume, weightUnit)}
            />
            <WorkoutSessionSummaryStat
              icon="dumbbell.fill"
              spokenValue={formatCount(i18n, "exercises", exercises.length)}
              title={t("workoutSummary.stats.exercises")}
              value={formatNumber(i18n, exercises.length)}
            />
            <WorkoutSessionSummaryStat
              icon="bolt.fill"
              spokenValue={formatCount(i18n, "sets", setsLogged)}
              title={t("workoutSession.stats.sets")}
              value={formatNumber(i18n, setsLogged)}
            />
          </View>

          <View
            accessibilityElementsHidden={trained.length === 0}
            accessibilityLabel={
              trained.length > 0
                ? t("workoutSummary.mapLabel", {
                    muscleGroups: trained.map(labels.muscleGroup).join(", "),
                  })
                : undefined
            }
            accessibilityRole={trained.length > 0 ? "image" : undefined}
            accessible={trained.length > 0}
            className={
              stacked ? "flex-row gap-3 self-center" : "flex-row gap-3"
            }
            importantForAccessibility={
              trained.length > 0 ? "yes" : "no-hide-descendants"
            }
            testID={SUMMARY_MUSCLE_MAP}
          >
            <MuscleMapFront
              groups={lit}
              height={MAP_HEIGHT}
              width={FRONT_WIDTH}
            />
            <MuscleMapBack
              groups={lit}
              height={MAP_HEIGHT}
              width={BACK_WIDTH}
            />
          </View>
        </View>
      </Card>

      <View className="gap-xs">
        <View className="px-lg">
          <Text
            accessibilityRole="header"
            className="text-title-3-emphasized text-foreground"
          >
            {t("workoutSummary.stats.exercises")}
          </Text>
        </View>
        <View className="px-sm">
          <Card padding="none">
            {/* Clips a pressed first or last row to the card's corners. */}
            <View className="rounded-card overflow-hidden py-1">
              {exercises.map((exercise, index) => (
                <Fragment key={exercise.id}>
                  {index > 0 && <Separator className="mr-sm ml-19.5 w-auto" />}
                  <WorkoutSessionSummaryExerciseRow
                    exercise={shownBySlug[exercise.exercise_slug]}
                    personalRecord={personalRecordFor(exercise.exercise_slug)}
                    weightUnit={weightUnit}
                    planId={workoutSession.plan?.id ?? null}
                    routineId={workoutSession.routine?.id ?? null}
                    sessionId={workoutSession.id}
                    workoutSessionExercise={exercise}
                  />
                </Fragment>
              ))}
            </View>
          </Card>
        </View>
      </View>

      {thisWeek}
    </View>
  );
};

export default WorkoutSessionSummaryView;
