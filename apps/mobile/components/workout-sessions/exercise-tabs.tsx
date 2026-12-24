import { exerciseProgress } from "@fitme/core";
import type { ExerciseProgress } from "@fitme/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, View } from "react-native";
import type { LayoutChangeEvent, ScrollViewInstance } from "react-native";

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

export const EXERCISE_TAB_PROGRESS = "exercise-tab-progress";
export const EXERCISE_TAB_DONE = "exercise-tab-done";
export const ADD_EXERCISE_TAB = "exercise-tab-add";

/** Where a tab sits in the row, once laid out. */
interface TabFrame {
  width: number;
  x: number;
}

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
  onPress: () => void;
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
const AddExerciseTab = ({ onPress }: { onPress: () => void }) => {
  const { t } = useTranslation();

  return (
    <Pressable
      accessibilityLabel={t("workoutSession.addExercise")}
      accessibilityRole="button"
      className="p-1.5"
      onPress={onPress}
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

  // The tab on screen in the middle of the row, as far as the row goes.
  useEffect(() => {
    if (current && rowWidth > 0) {
      row.current?.scrollTo({
        animated: true,
        x: Math.max(0, current.x - (rowWidth - current.width) / 2),
      });
    }
  }, [current, rowWidth]);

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
        onLayout={onRowLayout}
        ref={row}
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
            onPress={() => {
              if (exercise.id !== currentId) {
                onSelect(exercise.id);
              }
            }}
            progress={exerciseProgress(exercise.sets)}
          />
        ))}
        {onAdd ? <AddExerciseTab onPress={onAdd} /> : null}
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
