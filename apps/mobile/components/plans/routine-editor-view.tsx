import { MAX_PLAN_NAME_LENGTH } from "@fitme/core";
import { unitName } from "@fitme/i18n";
import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import DraftSetRow from "~/components/plans/draft-set-row";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { DropdownMenu } from "~/components/ui/dropdown-menu";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Separator } from "~/components/ui/separator";
import { Text } from "~/components/ui/text";
import { H4 } from "~/components/ui/typography";
import ExerciseCardHeader from "~/components/views/exercise-card-header";
import { shownExercise, useExercises } from "~/hooks/queries/library";
import type { ShownExercise } from "~/hooks/queries/library";
import type { FullPlan } from "~/hooks/queries/plans";
import { useI18n } from "~/lib/i18n";
import {
  addDraftSet,
  canAddDraftExercise,
  canAddDraftSet,
  moveDraftExercise,
  removeDraftExercise,
  renameDraftRoutine,
} from "~/lib/plan-draft";
import type {
  DraftChange,
  DraftExercise,
  DraftRoutine,
} from "~/lib/plan-draft";
import { cn } from "~/lib/utils";

import {
  SET_CHECK_COLUMN_CLASS,
  SET_NUMBER_COLUMN_CLASS,
  SET_TABLE_MAX_FONT_SCALE,
} from "../forms/workout-session-exercise-set-form";

/**
 * One column heading, on one line: a word wider than its column (a long
 * translation, or a large text size) shrinks to fit rather than breaking
 * mid-word.
 */
const ColumnHeading = ({
  children,
  className,
}: {
  children: string;
  className: string;
}) => (
  <Text
    adjustsFontSizeToFit
    className={cn("text-center", className)}
    maxFontSizeMultiplier={SET_TABLE_MAX_FONT_SCALE}
    numberOfLines={1}
    variant="small"
  >
    {children}
  </Text>
);

/**
 * The set table's column headings, lined up with `DraftSetRow`'s cells: the
 * same gap, and the weight twice as wide as the reps or the rest.
 */
const SetColumns = ({ weightLabel }: { weightLabel: string }) => {
  const { t } = useTranslation();

  return (
    <View
      accessibilityElementsHidden
      className="gap-xs flex-row items-center"
      importantForAccessibility="no-hide-descendants"
    >
      <View className={SET_NUMBER_COLUMN_CLASS} />
      <ColumnHeading className="flex-1">{t("sets.columns.reps")}</ColumnHeading>
      <ColumnHeading className="flex-2">{weightLabel}</ColumnHeading>
      <ColumnHeading className="flex-1">{t("sets.columns.rest")}</ColumnHeading>
      <View className={SET_CHECK_COLUMN_CLASS} />
    </View>
  );
};

interface DraftExerciseCardProps {
  exercise: DraftExercise;
  index: number;
  onChange: DraftChange;
  onReplace: (exerciseKey: string) => void;
  shown: ShownExercise;
  total: number;
  weightLabel: string;
  routineKey: string;
}

/**
 * One Exercise of the Routine: its Library name and thumbnail (its slug's
 * name while the Library hasn't resolved it), the menu that moves, replaces
 * or removes it, and its sets as rows with Add Set under them.
 */
const DraftExerciseCard = ({
  exercise,
  index,
  onChange,
  onReplace,
  shown,
  total,
  weightLabel,
  routineKey,
}: DraftExerciseCardProps) => {
  const { t } = useTranslation();
  const { name } = shown;

  const items = useMemo(() => {
    const actions: {
      destructive?: boolean;
      label: string;
      onPress: () => void;
      systemImage:
        | "arrow.up"
        | "arrow.down"
        | "arrow.left.arrow.right"
        | "trash";
    }[] = [];

    if (index > 0) {
      actions.push({
        label: t("planEditor.routine.moveUp", { name }),
        onPress: () =>
          onChange((draft) =>
            moveDraftExercise(draft, routineKey, exercise.key, -1)
          ),
        systemImage: "arrow.up",
      });
    }

    if (index < total - 1) {
      actions.push({
        label: t("planEditor.routine.moveDown", { name }),
        onPress: () =>
          onChange((draft) =>
            moveDraftExercise(draft, routineKey, exercise.key, 1)
          ),
        systemImage: "arrow.down",
      });
    }

    actions.push(
      {
        label: t("planEditor.routine.replace", { name }),
        onPress: () => onReplace(exercise.key),
        systemImage: "arrow.left.arrow.right",
      },
      {
        destructive: true,
        label: t("planEditor.routine.remove", { name }),
        onPress: () =>
          onChange((draft) =>
            removeDraftExercise(draft, routineKey, exercise.key)
          ),
        systemImage: "trash",
      }
    );

    return actions;
  }, [exercise.key, index, name, onChange, onReplace, t, total, routineKey]);

  const addSet = useCallback(
    () => onChange((draft) => addDraftSet(draft, routineKey, exercise.key)),
    [exercise.key, onChange, routineKey]
  );

  return (
    <Card testID={`draft-exercise-${index + 1}`}>
      <View className="gap-sm">
        <ExerciseCardHeader
          exercise={shown}
          trailing={
            <DropdownMenu
              accessibilityLabel={t("planEditor.routine.exerciseActions", {
                name,
              })}
              items={items}
              systemImage="ellipsis"
            />
          }
        />
        <SetColumns weightLabel={weightLabel} />
        {exercise.sets.map((set, at) => (
          <DraftSetRow
            canRemove={exercise.sets.length > 1}
            exerciseKey={exercise.key}
            key={set.key}
            onChange={onChange}
            order={at + 1}
            set={set}
            routineKey={routineKey}
          />
        ))}
        <Separator />
        {/* The Workout Session's Add Set, so the same control reads the same
          one Screen away. */}
        <Button
          disabled={!canAddDraftSet(exercise)}
          fill
          icon="plus"
          label={t("sets.addSet")}
          onPress={addSet}
          size="sm"
          testID={`add-draft-set-${index + 1}`}
          variant="ghost"
        />
      </View>
    </Card>
  );
};

interface RoutineEditorViewProps {
  onAddExercise: () => void;
  onChange: DraftChange;
  onReplaceExercise: (exerciseKey: string) => void;
  /** The unit its sets' weights are in, from the Plan's own read. */
  weightUnit: FullPlan["weight_unit"];
  routine: DraftRoutine;
}

/**
 * The Routine editor's form: the Routine's name, then its Exercises in the
 * order they're performed, each with its sets. Every change goes straight
 * into the draft (`onChange`), which the Plan editor's one Save sends; this
 * Screen has no Save of its own.
 */
const RoutineEditorView = ({
  onAddExercise,
  onChange,
  onReplaceExercise,
  weightUnit,
  routine,
}: RoutineEditorViewProps) => {
  const { t } = useTranslation();
  const i18n = useI18n();
  const weightLabel = unitName(i18n, weightUnit);

  const shownBySlug = useExercises(
    routine.exercises.map((exercise) => exercise.exerciseSlug)
  );

  const setName = useCallback(
    (name: string) =>
      onChange((draft) => renameDraftRoutine(draft, routine.key, name)),
    [onChange, routine.key]
  );

  const trimmedName = routine.name.trim();
  let nameError: string | undefined;

  if (trimmedName === "") {
    nameError = t("planEditor.routine.errors.nameRequired");
  } else if (trimmedName.length > MAX_PLAN_NAME_LENGTH) {
    nameError = t("planEditor.errors.nameTooLong", {
      max: MAX_PLAN_NAME_LENGTH,
    });
  }

  return (
    <View className="gap-lg flex flex-col items-stretch justify-center">
      <View className="flex flex-col items-stretch justify-center gap-2">
        <Label>{t("planEditor.routine.name")}</Label>
        <Input
          error={nameError}
          onChangeText={setName}
          placeholder={t("planEditor.routine.namePlaceholder")}
          testID="routine-name"
          value={routine.name}
        />
      </View>

      <View className="gap-sm flex flex-col items-stretch justify-center">
        <H4>{t("planEditor.routine.exercises")}</H4>
        {routine.exercises.length > 0 ? (
          <Text variant="muted">{t("planEditor.routine.exercisesHint")}</Text>
        ) : null}
        {routine.exercises.length > 0 ? (
          routine.exercises.map((exercise, index) => (
            <DraftExerciseCard
              exercise={exercise}
              index={index}
              key={exercise.key}
              onChange={onChange}
              onReplace={onReplaceExercise}
              shown={
                shownBySlug[exercise.exerciseSlug] ??
                shownExercise(exercise.exerciseSlug, null)
              }
              total={routine.exercises.length}
              weightLabel={weightLabel}
              routineKey={routine.key}
            />
          ))
        ) : (
          <Text variant="muted">{t("planEditor.routine.noExercises")}</Text>
        )}
        <Button
          className="self-start"
          disabled={!canAddDraftExercise(routine)}
          fill={false}
          icon="plus"
          label={t("planEditor.routine.addExercise")}
          onPress={onAddExercise}
          size="lg"
          testID="add-draft-exercise"
          variant="secondary"
        />
      </View>
    </View>
  );
};

export default RoutineEditorView;
