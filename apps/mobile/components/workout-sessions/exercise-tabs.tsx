import { exerciseProgress } from "@fitme/core";
import type { ExerciseProgress } from "@fitme/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, View } from "react-native";
import type {
  GestureResponderEvent,
  LayoutChangeEvent,
  ScrollViewInstance,
} from "react-native";

import ExerciseImage from "~/components/exercises/exercise-image";
import { SymbolImage } from "~/components/symbol-image";
import { useWithAddedSets, useWithoutRemovedSets } from "~/hooks/added-sets";
import { shownExercise, useExercises } from "~/hooks/queries/library";
import type { ShownExercise } from "~/hooks/queries/library";
import type { WorkoutSession } from "~/hooks/queries/workout-sessions";
import { cn } from "~/lib/utils";

/** The thumbnail's side and corner radius (Figma's `ExerciseTab`). */
const THUMBNAIL_SIZE = 56;
const THUMBNAIL_RADIUS = 12;

/**
 * How long the row takes no drag for once it starts sliding to the tab on
 * screen: well past UIKit's animated scroll, about 0.35 s on a simulator.
 */
const SLIDE_MS = 600;

/** How far a touch may move, in points, and still be a tap on a tab. */
const TAP_SLOP = 10;

/** What a touch on the row started on: a tab's id, or "+". */
const ADD = "add";

export const EXERCISE_TAB_PROGRESS = "exercise-tab-progress";
export const EXERCISE_TAB_DONE = "exercise-tab-done";
export const ADD_EXERCISE_TAB = "exercise-tab-add";

/** Where a tab sits in the row, once laid out. */
interface TabFrame {
  width: number;
  x: number;
}

/** A touch that started on a tab or "+", where it started. */
interface TabTouch {
  id: string;
  pageX: number;
  pageY: number;
}

/**
 * Whether a touch that started at `start` and ended with `end` moved past a
 * tap. A press with no coordinates (VoiceOver's, a test's) never did.
 */
const hasMoved = (
  start: TabTouch | null,
  end: Partial<Pick<TabTouch, "pageX" | "pageY">> | undefined
) =>
  start !== null &&
  end?.pageX !== undefined &&
  end.pageY !== undefined &&
  (Math.abs(end.pageX - start.pageX) > TAP_SLOP ||
    Math.abs(end.pageY - start.pageY) > TAP_SLOP);

/**
 * How far along an Exercise is, drawn on its thumbnail: nothing before its
 * first logged set, then a bar filling with the share logged, then, once all
 * are, the bar full under the background at 70% over the thumbnail.
 */
const ProgressOverlay = ({ logged, state, total }: ExerciseProgress) => {
  if (state === "todo") {
    return null;
  }

  return (
    <>
      {state === "done" ? (
        <View
          className="bg-background absolute inset-0 opacity-70"
          testID={EXERCISE_TAB_DONE}
        />
      ) : null}
      <View
        className="bg-background absolute right-1.5 bottom-1.5 left-1.5 h-1.5 rounded-full p-px"
        testID={EXERCISE_TAB_PROGRESS}
      >
        <View
          className="bg-primary h-full rounded-xs"
          style={{ width: `${(logged / total) * 100}%` }}
        />
      </View>
    </>
  );
};

interface ExerciseTabProps {
  exercise: ShownExercise;
  isSelected: boolean;
  onLayout: (event: LayoutChangeEvent) => void;
  onPress: (event: GestureResponderEvent) => void;
  onTouchStart: (event: GestureResponderEvent) => void;
  progress: ExerciseProgress;
}

/**
 * One Exercise of the Workout Session (Figma's `ExerciseTab`): its thumbnail
 * with its progress, the one on screen on the card fill with a lime outline.
 */
const ExerciseTab = ({
  exercise,
  isSelected,
  onLayout,
  onPress,
  onTouchStart,
  progress,
}: ExerciseTabProps) => {
  const { t } = useTranslation();

  return (
    <Pressable
      accessibilityLabel={t("workoutSessionExercise.tab", {
        exercise: exercise.name,
        logged: progress.logged,
        total: progress.total,
      })}
      accessibilityRole="tab"
      accessibilityState={{ selected: isSelected }}
      className={cn(
        "border-continuous rounded-2xl",
        isSelected ? "bg-card border-primary border-2 p-1" : "p-1.5"
      )}
      onLayout={onLayout}
      onPress={onPress}
      onTouchStart={onTouchStart}
    >
      <View className="border-continuous overflow-hidden rounded-xl">
        <ExerciseImage
          exercise={exercise}
          radius={THUMBNAIL_RADIUS}
          size={THUMBNAIL_SIZE}
        />
        <ProgressOverlay {...progress} />
      </View>
    </Pressable>
  );
};

/**
 * The row's last item while the Workout Session is open (Figma's
 * `ExerciseTabAdd`): a hollow tile the size of a thumbnail with a muted plus,
 * adding an Exercise.
 */
const AddExerciseTab = ({
  onPress,
  onTouchStart,
}: {
  onPress: (event: GestureResponderEvent) => void;
  onTouchStart: (event: GestureResponderEvent) => void;
}) => {
  const { t } = useTranslation();

  return (
    <Pressable
      accessibilityLabel={t("workoutSession.addExercise")}
      accessibilityRole="button"
      className="p-1.5"
      onPress={onPress}
      onTouchStart={onTouchStart}
      testID={ADD_EXERCISE_TAB}
    >
      {/* size-14: the thumbnail's 56 pt. */}
      <View className="border-input border-continuous size-14 items-center justify-center rounded-xl border">
        <SymbolImage
          className="text-body-emphasized text-muted-foreground"
          name="plus"
        />
      </View>
    </Pressable>
  );
};

interface ExerciseTabsProps {
  /** The Workout Session Exercise on screen. */
  currentId: string;
  /** Whether the content under the row has scrolled: a line under it then. */
  isScrolled: boolean;
  /** Adds an Exercise: the "+" ending the row, none without it. */
  onAdd?: () => void;
  /** Switches to another Workout Session Exercise. */
  onSelect: (exerciseId: string) => void;
  workoutSession: WorkoutSession;
}

/**
 * The Workout Session's Exercises as a row of tabs, in their stored order
 * (the same Exercise twice is two tabs), each with how many of its sets are
 * logged, counted from the rows its sets table shows: the added ones in, the
 * ones being removed out. The row scrolls to keep the one on screen in view.
 * Pinned on the Screen's own color over the content, with a line under it
 * once that has scrolled. Given `onAdd` (an open Workout Session), it ends
 * with "+" and shows with a single Exercise too; without it, none with a
 * single Exercise.
 */
export const ExerciseTabs = ({
  currentId,
  isScrolled,
  onAdd,
  onSelect,
  workoutSession: readSession,
}: ExerciseTabsProps) => {
  const workoutSession = useWithoutRemovedSets(useWithAddedSets(readSession));

  const exercises = workoutSession.exercises.toSorted(
    (a, b) => a.order - b.order
  );

  const shown = useExercises(
    exercises.map(({ exercise_slug }) => exercise_slug)
  );

  const row = useRef<ScrollViewInstance>(null);
  const [rowWidth, setRowWidth] = useState(0);
  const [frames, setFrames] = useState<Record<string, TabFrame>>({});
  const current = frames[currentId];

  // Where the row slides to: the tab on screen in its middle, as far as the
  // row goes. A touch on a sliding UIScrollView stops it, and the momentum
  // end that reports reaches JS just before the touch does, so React
  // Native's ScrollView takes the touch for one stopping its own scroll: the
  // tab never got the press and the row stayed off-centre (FIT-1393). With
  // scrolling off while it slides, a touch leaves the slide alone and goes
  // to the tab, whose switch then slides on from where the row is.
  const slideX =
    current && rowWidth > 0
      ? Math.max(0, current.x - (rowWidth - current.width) / 2)
      : null;

  const slideKey = slideX === null ? null : `${currentId}:${slideX}`;
  // The slide the row last settled after, so it takes drags again.
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const isSliding = slideKey !== null && slideKey !== settledKey;

  // React Native's ScrollView also takes a touch for itself within 16 ms of
  // a slide ending on its own, and the slide ends about when a second tap
  // lands. Each tab notes the touch starting on it (touch events reach it
  // whoever is the responder), so a tap the row took is still the tab's;
  // but not once the User has scrolled the row by hand, where a tap that
  // stops a fling only stops it, as anywhere on iOS.
  const touch = useRef<TabTouch | null>(null);
  const isHandScrolled = useRef(false);

  useEffect(() => {
    if (slideKey === null || slideX === null) {
      return;
    }

    isHandScrolled.current = false;
    row.current?.scrollTo({ animated: true, x: slideX });
    const settle = setTimeout(() => setSettledKey(slideKey), SLIDE_MS);

    return () => {
      clearTimeout(settle);
      // Whatever comes next slides, even back to where this one started.
      setSettledKey(null);
    };
  }, [slideKey, slideX]);

  const press = (id: string) => {
    if (id === ADD) {
      onAdd?.();
    } else if (id !== currentId) {
      onSelect(id);
    }
  };

  const noteTouch = (id: string, { nativeEvent }: GestureResponderEvent) => {
    touch.current = { id, pageX: nativeEvent.pageX, pageY: nativeEvent.pageY };
  };

  // While the row slides it takes no drag, so nothing cancels a tab's touch
  // that moves: a short drag over the tabs then would land as a press.
  const onTabPress = (id: string, { nativeEvent }: GestureResponderEvent) => {
    const started = touch.current;
    touch.current = null;

    if (!hasMoved(started?.id === id ? started : null, nativeEvent)) {
      press(id);
    }
  };

  const onRowRelease = ({ nativeEvent }: GestureResponderEvent) => {
    const started = touch.current;
    touch.current = null;

    const isTap =
      started !== null &&
      !isHandScrolled.current &&
      !hasMoved(started, nativeEvent);

    if (isTap) {
      press(started.id);
    }
  };

  const onRowLayout = useCallback((event: LayoutChangeEvent) => {
    setRowWidth(event.nativeEvent.layout.width);
  }, []);

  const onTabLayout = useCallback(
    (id: string, { nativeEvent }: LayoutChangeEvent) => {
      const { width, x } = nativeEvent.layout;

      setFrames((known) =>
        known[id]?.x === x && known[id]?.width === width
          ? known
          : { ...known, [id]: { width, x } }
      );
    },
    []
  );

  if (exercises.length < 2 && !onAdd) {
    return null;
  }

  return (
    <View className="bg-background">
      <ScrollView
        accessibilityRole="tablist"
        contentContainerClassName="px-2.5 py-2"
        horizontal
        // A tap with the keyboard up goes to the tab, which closes it; the
        // default spent it on closing the keyboard alone (FIT-1393).
        keyboardShouldPersistTaps="handled"
        onLayout={onRowLayout}
        // The row's own touch: a tap it took for itself, never a drag.
        onResponderRelease={onRowRelease}
        onScrollBeginDrag={() => {
          isHandScrolled.current = true;
        }}
        // Capture: before the tab under it notes the touch.
        onTouchStartCapture={() => {
          touch.current = null;
        }}
        ref={row}
        scrollEnabled={!isSliding}
        showsHorizontalScrollIndicator={false}
        testID="exercise-tabs"
      >
        {exercises.map((exercise) => (
          <ExerciseTab
            exercise={
              shown[exercise.exercise_slug] ??
              shownExercise(exercise.exercise_slug, null)
            }
            isSelected={exercise.id === currentId}
            key={exercise.id}
            onLayout={(event) => onTabLayout(exercise.id, event)}
            onPress={(event) => onTabPress(exercise.id, event)}
            onTouchStart={(event) => noteTouch(exercise.id, event)}
            progress={exerciseProgress(exercise.sets)}
          />
        ))}
        {onAdd ? (
          <AddExerciseTab
            onPress={(event) => onTabPress(ADD, event)}
            onTouchStart={(event) => noteTouch(ADD, event)}
          />
        ) : null}
      </ScrollView>
      {/* Always laid out, so the content never shifts as it appears. */}
      <View
        aria-hidden
        className={cn(
          "absolute right-0 bottom-0 left-0 h-px",
          isScrolled ? "bg-border" : "bg-transparent"
        )}
      />
    </View>
  );
};
