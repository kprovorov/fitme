import { countUnloggedSets } from "@fitme/core";
import {
  Stack,
  useLocalSearchParams,
  useNavigation,
  useRouter,
} from "expo-router";
import type {
  NavigationProp,
  ParamListBase,
} from "expo-router/react-navigation";
import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Keyboard, View } from "react-native";
import type {
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { ExerciseNote } from "~/components/notes/exercise-note";
import { NOTE_EDITOR_KEYBOARD_OFFSET } from "~/components/notes/note-editor";
import { Card } from "~/components/ui/card";
import ExerciseHistoryView from "~/components/views/exercise-history-view";
import type {
  ExerciseHistoryHandle,
  ExerciseHistoryTrigger,
} from "~/components/views/exercise-history-view";
import WorkoutExerciseSetsTableView from "~/components/views/workout-exercise-sets-table-view";
import { ExerciseTabs } from "~/components/workouts/exercise-tabs";
import { FinishWorkoutSuggestion } from "~/components/workouts/finish-workout-suggestion";
import RestTimer from "~/components/workouts/rest-timer";
import type { Rest } from "~/components/workouts/rest-timer";
import WorkoutExerciseHeader from "~/components/workouts/workout-exercise-header";
import WorkoutUnavailable from "~/components/workouts/workout-unavailable";
import { useWithAddedSets, useWithoutRemovedSets } from "~/hooks/added-sets";
import { useEndedWorkout } from "~/hooks/ended-workout";
import { isWorkoutMovingOn } from "~/hooks/ending-workout";
import {
  newPickerOpenerKey,
  useExerciseAddedListener,
} from "~/hooks/exercise-picker-adds";
import { useExercise, useExerciseDetailQuery } from "~/hooks/queries/library";
import type { SavedWorkoutExerciseSet } from "~/hooks/queries/workout-exercise-sets";
import { useWorkoutQuery } from "~/hooks/queries/workouts";
import type { Workout, WorkoutSet } from "~/hooks/queries/workouts";
import { nextUnloggedSet, useShownSets } from "~/hooks/shown-sets";
import type { ShownSet } from "~/hooks/shown-sets";
import { UnsavedNotesProvider, useUnsavedNotes } from "~/hooks/unsaved-notes";

const LOADING = "workout-exercise-loading";

/** Gap between the end of the content and the floating rest timer. */
const REST_TIMER_GAP = 16;

/**
 * How close to the end of the screen, in screens, the next page of the
 * Exercise's history is read at.
 */
const HISTORY_NEAR_END_THRESHOLD = 0.5;

/** How often scrolling reports its position, in milliseconds. */
const SCROLL_EVENT_THROTTLE_MS = 16;

/**
 * Switching the Exercise on screen (its tabs), and the note editors it asks
 * about first: they say whether they hold unsaved text, since a switch isn't
 * a navigation their own leave guard sees. It changes the Exercise in this
 * route, so back still goes to the Workout however often the User
 * switched; the content starts over (keyed by the Exercise): at the top, reps
 * or weight typed but not logged dropped. The rest, the screen's, keeps
 * counting.
 */
const useExerciseSwitch = () => {
  const router = useRouter();
  const navigation = useNavigation();
  const { askBeforeDroppingNotes, notes } = useUnsavedNotes();

  const switchTo = useCallback(
    (id: string) => {
      askBeforeDroppingNotes(() => {
        // A Discard answered after the screens moved on (the Workout ended
        // elsewhere) would set another Screen's params.
        if (navigation.isFocused()) {
          // The tabs take a tap with the keyboard up: it closes here, once
          // the switch goes ahead, so Keep Editing leaves it up.
          Keyboard.dismiss();
          router.setParams({ exerciseId: id });
        }
      });
    },
    [askBeforeDroppingNotes, navigation, router]
  );

  return { askBeforeDroppingNotes, switchTo, unsavedNotes: notes };
};

/**
 * "+" on the tabs: opens the Exercise picker over this screen (asking about
 * an unsaved note first, as a switch does) and switches to the Exercise it
 * adds, in this route, so back still goes to the Workout. The
 * picker reads the Workout again once it has added, so the new
 * Exercise is `addedId` until that read has it: the screen shows loading for
 * it while the read runs, not the load error it shows for one that's gone.
 */
const useAddExercise = ({
  askBeforeDroppingNotes,
  workoutId,
}: {
  askBeforeDroppingNotes: (change: () => void) => void;
  workoutId: string;
}) => {
  const router = useRouter();
  const navigation = useNavigation<NavigationProp<ParamListBase>>();
  // One per mount, as the picker keeps its own choice keys.
  const opener = useMemo(() => newPickerOpenerKey(), []);
  const [addedId, setAddedId] = useState<string | null>(null);

  useExerciseAddedListener(opener, (id) => {
    setAddedId(id);
    // This route's own, though the picker is still over it.
    navigation.setParams({ exerciseId: id });
  });

  const addExercise = useCallback(() => {
    askBeforeDroppingNotes(() => {
      if (navigation.isFocused()) {
        // As a switch closes the keyboard: the field stays mounted under
        // the picker, so nothing else would.
        Keyboard.dismiss();
        router.push({
          params: { opener, workoutId },
          pathname: "/workouts/[workoutId]/exercise-picker",
        });
      }
    });
  }, [askBeforeDroppingNotes, navigation, opener, router, workoutId]);

  return { addExercise, addedId };
};

/** A Workout's Exercises, each with the sets it shows. */
type ShownExercises = readonly {
  id: string;
  sets: WorkoutSet[];
}[];

/**
 * How many sets the Exercises still have to log, leaving out `exceptId`'s:
 * as Finish counts them.
 */
const setsLeftToLog = (exercises: ShownExercises, exceptId?: string) =>
  countUnloggedSets({
    exercises: exercises.filter(({ id }) => id !== exceptId),
  });

/**
 * The screen's rest: started after a set with a planned rest while any
 * Exercise still has a set to log, so there's one between Exercises too and
 * none after the workout's last set. It belongs to the screen, not to the
 * Exercise shown, so it keeps counting across a switch. Between two sets of
 * one Exercise it names the next set of the Exercise on screen; started by an
 * Exercise's last set it names none.
 */
const useRest = ({
  exerciseId,
  isFinished,
  shownSets,
  workout,
}: {
  exerciseId: string;
  isFinished: boolean;
  shownSets: readonly ShownSet[];
  workout: Workout | undefined;
}) => {
  const [rest, setRest] = useState<Rest | null>(null);
  // The read a rest was started on, until the next one lands.
  const [restReadOn, setRestReadOn] = useState<Workout | null>(null);

  // Its Exercises with the sets they show: blank added ones in, the ones
  // being removed out.
  const { exercises } = useWithoutRemovedSets(
    useWithAddedSets({
      exercises: workout?.exercises ?? [],
      finished_at: workout?.finished_at,
    })
  );

  // A rest started on a read from before another Exercise's last set was
  // logged (its re-read still on its way) goes once the next read says
  // nothing is left to log. Only that one: sets removed later leave it be.
  if (restReadOn && workout !== restReadOn) {
    setRestReadOn(null);

    if (setsLeftToLog(exercises) === 0) {
      setRest(null);
    }
  }

  // A finished Workout has no rest to count down, however it was finished.
  const shownRest = isFinished ? null : rest;

  const handleSetLogged = useCallback(
    (set: SavedWorkoutExerciseSet, hasNextSet: boolean) => {
      if (
        isFinished ||
        !set.rest_recommended ||
        !(hasNextSet || setsLeftToLog(exercises, exerciseId) > 0)
      ) {
        setRest(null);
        setRestReadOn(null);

        return;
      }

      setRestReadOn(workout ?? null);

      setRest({
        duration: set.rest_recommended,
        endsAt: Date.now() + set.rest_recommended * 1000,
        loggedSetId: set.id,
        namesNextSet: hasNextSet,
      });
    },
    [exerciseId, exercises, isFinished, workout]
  );

  const adjustRest = useCallback((seconds: number) => {
    setRest((current) =>
      current
        ? {
            ...current,
            duration: Math.max(1, current.duration + seconds),
            endsAt: current.endsAt + seconds * 1000,
          }
        : null
    );
  }, []);

  const endRest = useCallback(() => setRest(null), []);

  const nextSetNumber = shownRest?.namesNextSet
    ? (nextUnloggedSet(shownSets, shownRest.loggedSetId)?.number ?? null)
    : null;

  return { adjustRest, endRest, handleSetLogged, nextSetNumber, shownRest };
};

const WorkoutExerciseScreen = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // SAFETY: The imported design tokens define --color-foreground as a hex color string.
  const foreground = useCSSVariable("--color-foreground") as string;
  // SAFETY: The imported design tokens define --color-background as a hex color string.
  const background = useCSSVariable("--color-background") as string;

  const {
    planId: _planId,
    routineId: _routineId,
    workoutId,
    exerciseId,
  } = useLocalSearchParams<{
    planId: string;
    routineId: string;
    workoutId: string;
    exerciseId: string;
  }>();

  // The Exercise comes from its Workout's read: a failed refresh
  // keeps it on screen, and with none read yet it's the load error. One the
  // Workout no longer has (removed elsewhere) is the load error too.
  const {
    data: workout,
    error,
    isError,
    isFetching,
    refetch,
  } = useWorkoutQuery({
    variables: { workoutId },
  });

  // Finished or deleted elsewhere: the Workout's screens move on, this one
  // included, as from the Workout screen.
  useEndedWorkout(workoutId);

  const workoutExercise = workout?.exercises.find(
    ({ id }) => id === exerciseId
  );

  const isFinished = !!workout?.finished_at;

  const shownSets = useShownSets(exerciseId, workoutExercise?.sets, isFinished);

  const [restTimerHeight, setRestTimerHeight] = useState(0);
  const exercise = useExercise(workoutExercise?.exercise_slug);

  // The description is only in the Exercise in full; the rest shows from the
  // summary meanwhile.
  const { data: exerciseDetail } = useExerciseDetailQuery(
    workoutExercise?.exercise_slug ?? ""
  );

  // The guide reads the Exercise from the Library: none for one it
  // doesn't know (or that hasn't resolved yet).
  const hasGuide = !!workoutExercise && exercise.isResolved;

  const openGuide = useCallback(() => {
    if (workoutExercise) {
      router.push(`/exercises/${exercise.slug}/guide`);
    }
  }, [exercise.slug, router, workoutExercise]);

  const { adjustRest, endRest, handleSetLogged, nextSetNumber, shownRest } =
    useRest({ exerciseId, isFinished, shownSets, workout });

  const { askBeforeDroppingNotes, switchTo, unsavedNotes } =
    useExerciseSwitch();

  const { addExercise, addedId } = useAddExercise({
    askBeforeDroppingNotes,
    workoutId,
  });

  // Just added from "+": loading while the read after the add runs. One
  // that lands without it, or fails, is the load error.
  const isAwaitingAdded =
    !workoutExercise && addedId === exerciseId && isFetching;

  // The Exercise whose content has scrolled: a line under the tabs then.
  const [scrolledExerciseId, setScrolledExerciseId] = useState<string | null>(
    null
  );

  const isScrolled = scrolledExerciseId === exerciseId;

  const handleRestTimerLayout = useCallback((event: LayoutChangeEvent) => {
    setRestTimerHeight(event.nativeEvent.layout.height);
  }, []);

  const retry = useCallback(() => {
    void refetch();
  }, [refetch]);

  // The history is a card inside this screen's scroll view, so the screen is
  // what notices its end coming: each page is read as the User scrolls there.
  // A drag ending there is told apart, since after a failed page only the
  // User's own gesture asks again (see `ExerciseHistoryHandle`).
  const history = useRef<ExerciseHistoryHandle | null>(null);

  const askForHistory = useCallback(
    (
      { nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>,
      trigger: ExerciseHistoryTrigger
    ) => {
      const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;

      const fromEnd =
        contentSize.height - contentOffset.y - layoutMeasurement.height;

      if (fromEnd <= HISTORY_NEAR_END_THRESHOLD * layoutMeasurement.height) {
        history.current?.loadMore(trigger);
      }
    },
    []
  );

  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      setScrolledExerciseId(
        event.nativeEvent.contentOffset.y > 0 ? exerciseId : null
      );
      askForHistory(event, "scroll");
    },
    [askForHistory, exerciseId]
  );

  const onScrollEndDrag = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) =>
      askForHistory(event, "drag-end"),
    [askForHistory]
  );

  const renderContent = () => {
    if (workout && workoutExercise) {
      return (
        <>
          <WorkoutExerciseHeader
            description={exerciseDetail?.short_description}
            exercise={exercise}
            onOpenGuide={hasGuide ? openGuide : undefined}
          />
          {/* Keyed by the stored slug, so Replace starts the new Exercise's
              own. */}
          <ExerciseNote
            exerciseName={exercise.name}
            exerciseSlug={exercise.slug}
            key={workoutExercise.exercise_slug}
            layout="inline"
            leavesWithoutAsking={isWorkoutMovingOn}
          />
          <Card>
            <WorkoutExerciseSetsTableView
              exerciseId={exerciseId}
              exerciseName={exercise.name}
              onSetLogged={handleSetLogged}
              previousSets={workoutExercise.previous_sets}
              readOnly={isFinished}
              workoutId={workoutId}
              weightUnit={workout.weight_unit}
              workoutExerciseSets={workoutExercise.sets}
            />
          </Card>
          <ExerciseHistoryView
            excludeId={exerciseId}
            exerciseSlug={workoutExercise.exercise_slug}
            ref={history}
          />
        </>
      );
    }

    if (!isAwaitingAdded && (isError || workout)) {
      return (
        <WorkoutUnavailable
          error={error}
          onRetry={retry}
          title={t("workoutExercise.loadErrorTitle")}
        />
      );
    }

    return (
      <View className="pt-lg items-center" testID={LOADING}>
        <ActivityIndicator colorClassName="accent-foreground" />
      </View>
    );
  };

  return (
    <>
      <Stack.Screen
        options={{
          headerBackButtonDisplayMode: "minimal",
          // Opaque, unlike other Screens' (docs/agents/ui.md): the tabs are
          // pinned under it, and the line goes under them, not the bar.
          headerShadowVisible: false,
          headerShown: true,
          headerStyle: { backgroundColor: background },
          headerTintColor: foreground,
          headerTitleStyle: {
            fontFamily: "NunitoSans-Bold",
            fontWeight: "bold",
          },
          title: workoutExercise ? exercise.name : "",
        }}
      />
      {workout && (workoutExercise || isAwaitingAdded) ? (
        <ExerciseTabs
          currentId={exerciseId}
          isScrolled={isScrolled}
          onAdd={isFinished ? undefined : addExercise}
          onSelect={switchTo}
          workout={workout}
        />
      ) : null}
      <KeyboardAwareScrollView
        bottomOffset={NOTE_EDITOR_KEYBOARD_OFFSET}
        contentContainerClassName="gap-sm grow px-sm pt-xs"
        contentContainerStyle={{
          paddingBottom:
            insets.bottom +
            16 +
            (shownRest ? restTimerHeight + REST_TIMER_GAP : 0),
        }}
        contentInsetAdjustmentBehavior="automatic"
        key={exerciseId}
        keyboardShouldPersistTaps="handled"
        onScroll={onScroll}
        onScrollEndDrag={onScrollEndDrag}
        scrollEventThrottle={SCROLL_EVENT_THROTTLE_MS}
        showsVerticalScrollIndicator={false}
        testID="workout-exercise-scroll"
      >
        <UnsavedNotesProvider notes={unsavedNotes}>
          {renderContent()}
        </UnsavedNotesProvider>
      </KeyboardAwareScrollView>
      {shownRest ? (
        <RestTimer
          bottomInset={insets.bottom}
          nextSetNumber={nextSetNumber}
          onAdjust={adjustRest}
          onEnd={endRest}
          onLayout={handleRestTimerLayout}
          rest={shownRest}
        />
      ) : null}
      <FinishWorkoutSuggestion
        isFinished={isFinished}
        screensAboveWorkout={1}
        workoutId={workoutId}
      />
    </>
  );
};

export default WorkoutExerciseScreen;
