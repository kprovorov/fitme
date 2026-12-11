import { rateLimitedFor } from "@fitme/api-client";
import { formatNumber } from "@fitme/i18n";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, ScrollView, View } from "react-native";
import type { LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScopedVariables } from "uniwind";

import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Text } from "~/components/ui/text";
import { H4 } from "~/components/ui/typography";
import PlannedRoutineExerciseCard from "~/components/views/planned-routine-exercise-card";
import { BlockedStart } from "~/components/workout-sessions/blocked-start";
import { StatRow } from "~/components/workout-sessions/workout-session-stats";
import { useExercises } from "~/hooks/queries/library";
import { usePlanQuery } from "~/hooks/queries/plans";
import type { FullPlan, PlanRoutine } from "~/hooks/queries/plans";
import {
  useOpenWorkoutSessionQuery,
  useOwnOpenWorkoutSession,
} from "~/hooks/queries/workout-sessions";
import {
  openSessionPath,
  useStartWorkout,
  workoutSessionPath,
} from "~/hooks/start-workout";
import { useI18n } from "~/lib/i18n";
import { cn } from "~/lib/utils";

/** Space between the content's end (or the pinned action) and the bottom. */
const BOTTOM_GAP = 16;

/**
 * The screen's one action, pinned above the safe area with the content
 * scrolling under it: Continue Workout when the Routine already has an open
 * Workout Session, the blocked Start while another Routine's is open,
 * otherwise Start Workout. Each replaces this screen with the Workout
 * Session screen, so Back goes wherever the User came from. Until the open
 * Workout Session has been read (`isOpenSessionKnown`), Start shows loading:
 * it never claims nothing is open before the read has said so.
 */
const RoutineAction = ({
  isOpenSessionKnown,
  onLayout,
  planId,
  routineId,
}: {
  isOpenSessionKnown: boolean;
  onLayout: (event: LayoutChangeEvent) => void;
  planId: string;
  routineId: string;
}) => {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();

  const openSession = useCallback(
    (sessionId: string) => {
      router.replace(workoutSessionPath(planId, routineId, sessionId));
    },
    [router, planId, routineId]
  );

  const { blockedBy, startWorkout, isStarting } = useStartWorkout(
    routineId,
    openSession
  );

  const ownOpenSession = useOwnOpenWorkoutSession(routineId);

  const continueWorkout = useCallback(() => {
    if (ownOpenSession) {
      openSession(ownOpenSession.id);
    }
  }, [openSession, ownOpenSession]);

  const continueBlocking = useCallback(() => {
    if (blockedBy) {
      router.replace(openSessionPath(blockedBy));
    }
  }, [router, blockedBy]);

  const renderAction = () => {
    if (ownOpenSession) {
      return (
        <Button
          icon="arrow.right"
          iconPosition="trailing"
          label={t("startWorkout.continue")}
          onPress={continueWorkout}
          size="lg"
        />
      );
    }

    if (blockedBy) {
      return (
        <BlockedStart
          blockedBy={blockedBy}
          onContinue={continueBlocking}
          size="lg"
        />
      );
    }

    return (
      <Button
        icon="arrow.right"
        iconPosition="trailing"
        isLoading={isStarting || !isOpenSessionKnown}
        label={t("startWorkout.start")}
        onPress={startWorkout}
        size="lg"
        testID="start-workout-button"
      />
    );
  };

  return (
    <ScopedVariables
      variables={{ "--routine-action-bottom": insets.bottom + BOTTOM_GAP }}
    >
      <View
        // Blocked, it's a bottom bar: its caption and the disabled Start would
        // be unreadable over the content scrolling under them.
        className={cn(
          "px-sm absolute inset-x-0 bottom-0 pb-(--routine-action-bottom)",
          blockedBy &&
            !ownOpenSession &&
            "border-border border-hairline bg-background-gradient-to pt-sm border-t"
        )}
        onLayout={onLayout}
        pointerEvents="box-none"
      >
        {renderAction()}
      </View>
    </ScopedVariables>
  );
};

/**
 * The Routine's name and planned stats, then a planned card per Exercise.
 * The planned Workout duration and the weights' unit are the Plan's.
 */
const RoutineContent = ({
  plan,
  routine,
}: {
  plan: FullPlan;
  routine: PlanRoutine;
}) => {
  const { t } = useTranslation();
  const i18n = useI18n();
  const exercises = routine.exercises.toSorted((a, b) => a.order - b.order);

  const shownBySlug = useExercises(
    exercises.map(({ exercise_slug }) => exercise_slug)
  );

  const setCount = exercises.reduce(
    (total, exercise) => total + exercise.sets.length,
    0
  );

  // The Plan's Workout duration, left out while it's unset (ADR 0017).
  const duration = plan.workout_duration;

  return (
    <>
      <Card variant="ghost">
        <View className="gap-sm">
          <H4>{routine.name}</H4>
          <StatRow
            stats={[
              ...(duration === null
                ? []
                : [
                    {
                      label: t("plannedRoutine.stats.duration"),
                      value: t("plannedRoutine.durationMinutes", {
                        minutes: duration,
                      }),
                    },
                  ]),
              {
                label: t("plannedRoutine.stats.exercises"),
                value: formatNumber(i18n, exercises.length),
              },
              {
                label: t("plannedRoutine.stats.sets"),
                value: formatNumber(i18n, setCount),
              },
            ]}
          />
        </View>
      </Card>
      {exercises.length > 0 ? (
        exercises.map((routineExercise) => (
          <PlannedRoutineExerciseCard
            exercise={shownBySlug[routineExercise.exercise_slug]}
            key={routineExercise.id}
            weightUnit={plan.weight_unit}
            routineExercise={routineExercise}
          />
        ))
      ) : (
        <View className="px-sm">
          <Text className="text-center" variant="muted">
            {t("plannedRoutine.noExercises")}
          </Text>
        </View>
      )}
    </>
  );
};

/**
 * A Routine of a Plan, read-only: the Workout Session screen's layout with
 * the Routine's targets instead of logged sets. It reads its Plan in full
 * (`GET /v1/plans/{id}`, the route's `planId`) and picks the Routine out of
 * it: there is no per-Routine route.
 */
const RoutineScreen = () => {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();

  const { planId, routineId } = useLocalSearchParams<{
    planId: string;
    routineId: string;
  }>();

  // `null` once the Plan is gone (deleted, missing or never the User's); a
  // failed refresh keeps the Plan read last.
  const {
    data: plan,
    error: planError,
    isError,
    refetch,
  } = usePlanQuery({ variables: { id: planId } });

  // `null` once the Routine is gone too: replaced by a Plan edit, so the
  // Plan no longer lists it.
  const routine = plan
    ? (plan.routines.find(({ id }) => id === routineId) ?? null)
    : plan;

  // Read alongside the Routine, so Start shows blocked from the first frame.
  // Once answered, a failed refresh keeps that answer; with no answer at all
  // the screen can't say whether Start is blocked, so it's the load error.
  const {
    data: openSession,
    error: openSessionError,
    isError: isOpenSessionError,
    refetch: refetchOpenSession,
  } = useOpenWorkoutSessionQuery();

  const isOpenSessionKnown = openSession !== undefined;
  const openSessionFailed = isOpenSessionError && !isOpenSessionKnown;
  // The pinned action's height, safe area included: the content ends above it.
  const [actionHeight, setActionHeight] = useState(0);

  const measureAction = useCallback((event: LayoutChangeEvent) => {
    setActionHeight(event.nativeEvent.layout.height);
  }, []);

  const retry = useCallback(() => {
    void refetch();
    void refetchOpenSession();
  }, [refetch, refetchOpenSession]);

  const goBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/");
    }
  }, [router]);

  // The Plan editor, opened with this Routine's editor already pushed.
  const editRoutine = useCallback(() => {
    router.push({
      params: { planId, routineId },
      pathname: "/plans/[planId]/edit",
    });
  }, [planId, router, routineId]);

  // The Routine the pinned action is for: none while it, or whether Start is
  // blocked, can't be shown.
  const shownRoutine = plan && routine && !openSessionFailed ? routine : null;

  const renderContent = () => {
    if (plan && shownRoutine) {
      return <RoutineContent plan={plan} routine={shownRoutine} />;
    }

    // Replaced by a Plan edit, or its Plan deleted.
    if (routine === null) {
      return (
        <View className="gap-sm pt-lg items-center">
          <Text className="text-center" variant="muted">
            {t("plannedRoutine.gone")}
          </Text>
          <Button
            fill={false}
            label={t("plannedRoutine.goBack")}
            onPress={goBack}
            size="lg"
            variant="secondary"
          />
        </View>
      );
    }

    if (isError || openSessionFailed) {
      const waitSeconds =
        rateLimitedFor(isError ? planError : null) ??
        (openSessionFailed ? rateLimitedFor(openSessionError) : null);

      return (
        <View className="gap-sm pt-lg items-center">
          <Text className="text-center" variant="muted">
            {waitSeconds === null
              ? t("plannedRoutine.loadError")
              : t("common.rateLimited", { seconds: waitSeconds })}
          </Text>
          <Button
            fill={false}
            label={t("common.tryAgain")}
            onPress={retry}
            size="lg"
            variant="secondary"
          />
        </View>
      );
    }

    return (
      <View className="pt-lg items-center" testID="routine-loading">
        <ActivityIndicator colorClassName="accent-foreground" />
      </View>
    );
  };

  return (
    <>
      {/* The Routine's name heads the content: the header only goes back. */}
      <Stack.Screen
        options={{
          headerBackButtonDisplayMode: "minimal",
          headerShown: true,
          headerTransparent: true,
          title: "",
          unstable_headerRightItems: shownRoutine
            ? () => [
                {
                  icon: { name: "square.and.pencil", type: "sfSymbol" },
                  label: t("plannedRoutine.edit"),
                  onPress: editRoutine,
                  type: "button",
                },
              ]
            : undefined,
        }}
      />
      <ScrollView
        contentContainerClassName="gap-sm px-sm pt-xs"
        contentContainerStyle={{
          paddingBottom: shownRoutine
            ? actionHeight + BOTTOM_GAP
            : insets.bottom + BOTTOM_GAP,
        }}
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
      >
        {renderContent()}
      </ScrollView>
      {shownRoutine ? (
        <RoutineAction
          isOpenSessionKnown={isOpenSessionKnown}
          onLayout={measureAction}
          planId={planId}
          routineId={shownRoutine.id}
        />
      ) : null}
    </>
  );
};

export default RoutineScreen;
