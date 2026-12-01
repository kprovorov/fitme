import type { MuscleGroup } from "@fitme/core";
import { loggedExercises } from "@fitme/core";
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
import { VStack } from "~/components/ui/vstack";
import SummaryHero from "~/components/workout-sessions/summary-hero";
import type { SummaryHeroTone } from "~/components/workout-sessions/summary-hero";
import { useExercises } from "~/hooks/queries/library";
import { useWorkoutSessionHistoryQuery } from "~/hooks/queries/workout-sessions";
import type { WorkoutSession } from "~/hooks/queries/workout-sessions";
import { useI18n } from "~/lib/i18n";

import WorkoutSessionSummaryExerciseRow from "./workout-session-summary-exercise-row";
import WorkoutSessionSummaryStat from "./workout-session-summary-stat";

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
 * The Workout Summary's content: its hero, then the stats, the Muscle Map and
 * the logged Exercises, or one card saying nothing was logged.
 */
const WorkoutSessionSummaryView = ({
  isCelebration,
  workoutSession,
}: WorkoutSessionSummaryViewProps) => {
  const i18n = useI18n();
  const { t } = useTranslation();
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

  const shownBySlug = useExercises(
    exercises.map(({ exercise_slug }) => exercise_slug)
  );

  // The Personal records are the server's (ADR 0015), as History shows them:
  // the session's own entry in History's read. A first result is the
  // baseline, so a first-ever session earns none; until History is read,
  // no trophy shows.
  const { data: history } = useWorkoutSessionHistoryQuery();

  const records = history?.sessions.find(
    ({ id }) => id === workoutSession.id
  )?.personal_records;

  const personalRecordFor = (slug: string) => {
    const record = records?.find(({ exercise_slug }) => exercise_slug === slug);

    return history && record
      ? { record, weightUnit: history.weightUnit }
      : null;
  };

  const muscleGroups = new Set<MuscleGroup>(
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

  const hero = (
    <SummaryHero
      date={formatDate(
        i18n,
        new Date(workoutSession.started_at),
        "weekdayDayMonthYear"
      )}
      tone={heroTone(isCelebration, isNothingLogged)}
      workoutName={workoutSession.workout?.name ?? t("history.untitledWorkout")}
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
      </View>
    );
  }

  return (
    <View className="gap-lg w-full">
      {hero}
      <View className="gap-md flex w-full flex-col items-stretch justify-center">
        <View className="px-md flex flex-row items-start justify-between gap-4">
          <VStack className="items-start">
            <WorkoutSessionSummaryStat
              icon="clock"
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
          </VStack>

          <View className="flex flex-row items-center justify-center gap-3">
            <MuscleMapFront groups={muscleGroups} />
            <MuscleMapBack groups={muscleGroups} />
          </View>
        </View>

        <Separator />

        <View className="gap-md flex w-full flex-col items-stretch justify-center">
          {exercises.map((exercise, index) => (
            <Fragment key={exercise.id}>
              {index > 0 && <Separator />}
              <WorkoutSessionSummaryExerciseRow
                exercise={shownBySlug[exercise.exercise_slug]}
                personalRecord={personalRecordFor(exercise.exercise_slug)}
                planId={workoutSession.plan?.id ?? null}
                sessionId={workoutSession.id}
                workoutId={workoutSession.workout?.id ?? null}
                workoutSessionExercise={exercise}
              />
            </Fragment>
          ))}
        </View>
      </View>
    </View>
  );
};

export default WorkoutSessionSummaryView;
