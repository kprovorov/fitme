import { experienceLevels, goals, places } from "@fitme/core";
import type { Goal } from "@fitme/core";
import { zodResolver } from "@hookform/resolvers/zod";
import { router, Stack } from "expo-router";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import type {
  ControllerFieldState,
  ControllerRenderProps,
} from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { SFSymbol } from "sf-symbols-typescript";
import { ScopedVariables } from "uniwind";
import { z } from "zod";

import { goalSymbol } from "~/components/plans/plan-symbols";
import { SymbolImage } from "~/components/symbol-image";
import { Button } from "~/components/ui/button";
import { ErrorMessage } from "~/components/ui/error-message";
import { HStack } from "~/components/ui/hstack";
import { Label } from "~/components/ui/label";
import { Slider } from "~/components/ui/slider";
import { Text } from "~/components/ui/text";
import { Textarea } from "~/components/ui/textarea";
import { H4, Muted } from "~/components/ui/typography";
import { VStack } from "~/components/ui/vstack";
import { arnoldRequestRoute } from "~/hooks/arnold-request";
import { useHeaderItemColors } from "~/hooks/header-item-colors";
import { useProfileQuery } from "~/hooks/queries/profiles";
import { useStackedLayout } from "~/hooks/stacked-layout";
import { useChoiceLabels } from "~/lib/choices";
import { numberInRange } from "~/lib/form-schemas";
import { i18n } from "~/lib/i18n";
import {
  planFormStartOf,
  planRequestMessage,
  WORKOUT_DURATION_SLIDER,
} from "~/lib/plan-request";
import { trainingPreferencesOf } from "~/lib/training-preferences";
import { cn } from "~/lib/utils";

export type PlanFormValues = z.infer<typeof formSchema>;

// Read when the form validates, so the message is in the App language then.
const required = () => i18n.t("planner.required");

const formSchema = z.object({
  experience_level: z.enum(experienceLevels, { error: required }),
  frequency: numberInRange(1, 7, required),
  goal: z.enum(goals, { error: required }),
  note: z.string().optional(),
  place: z.enum(places, { error: required }),
  workout_duration: numberInRange(1, 120, required),
});

// The goals, each with the planner's own short wording (`planner.goal.options`,
// by enum id), two tiles to a row, in core's order.
const GOAL_TILES_PER_ROW = 2;

const goalRows: Goal[][] = [];

for (let index = 0; index < goals.length; index += GOAL_TILES_PER_ROW) {
  goalRows.push(goals.slice(index, index + GOAL_TILES_PER_ROW));
}

const frequencyOptions = [1, 2, 3, 4, 5, 6, 7];

interface PlanFieldProps<TName extends keyof PlanFormValues> {
  field: ControllerRenderProps<PlanFormValues, TName>;
  fieldState: ControllerFieldState;
}

/**
 * The planner's option tiles are a bespoke layout (icons, disclaimers)
 * that SwiftUI's `Picker` can't express, so they keep a hand-drawn indicator
 * instead of using the shared SwiftUI `RadioGroup`.
 */
const RadioDot = ({
  selected,
  disabled,
}: {
  selected: boolean;
  disabled: boolean;
}) => (
  <View
    className={cn(
      "border-primary aspect-square h-5 w-5 items-center justify-center rounded-full border-2",
      disabled && "border-muted"
    )}
  >
    {selected ? (
      <View className="bg-primary aspect-square h-[10px] w-[10px] rounded-full" />
    ) : null}
  </View>
);

const RadioGroupItemWithLabel = ({
  value,
  label,
  disclaimer,
  disabled,
  isSelected,
  onSelect,
  testID,
}: {
  value: string;
  label: string;
  disclaimer?: string;
  disabled: boolean;
  isSelected: boolean;
  onSelect: (value: string) => void;
  testID?: string;
}) => {
  const handlePress = useCallback(() => {
    if (!disabled) {
      onSelect(value);
    }
  }, [disabled, onSelect, value]);

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: isSelected, disabled }}
      className={`bg-card flex flex-1 flex-row items-center justify-start gap-2 rounded-lg border-2 p-4 ${
        isSelected ? "border-primary" : "border-transparent"
      } ${disabled ? "opacity-50" : ""}`}
      onPress={handlePress}
      testID={testID}
    >
      <RadioDot disabled={disabled} selected={isSelected} />
      <View className="flex flex-1 flex-col items-start justify-center gap-0 p-0">
        <Label
          disabled={disabled}
          nativeID={`label-for-${value}`}
          onPress={handlePress}
        >
          {label}
        </Label>
        {!!disclaimer && <Muted>{disclaimer}</Muted>}
      </View>
    </Pressable>
  );
};

const RadioGroupItemTileWithIcon = ({
  value,
  label,
  icon,
  disabled,
  isSelected,
  onSelect,
  testID,
}: {
  value: string;
  label: string;
  icon?: SFSymbol;
  disabled: boolean;
  isSelected: boolean;
  onSelect: (value: string) => void;
  testID?: string;
}) => {
  const handlePress = useCallback(() => {
    if (!disabled) {
      onSelect(value);
    }
  }, [disabled, onSelect, value]);

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: isSelected, disabled }}
      className={`bg-card flex min-h-28 flex-1 flex-col items-center justify-start gap-2 rounded-lg border-2 p-4 ${
        isSelected ? "border-primary" : "border-transparent"
      } ${disabled ? "opacity-50" : ""}`}
      onPress={handlePress}
      testID={testID}
    >
      {icon ? (
        <SymbolImage
          className={cn(
            "text-title-2",
            isSelected ? "text-primary" : "text-muted-foreground"
          )}
          name={icon}
        />
      ) : null}
      <Label
        className="text-center"
        disabled={disabled}
        nativeID={`label-for-${value}`}
        onPress={handlePress}
      >
        {label}
      </Label>
    </Pressable>
  );
};

const RadioGroupItemTile = ({
  value,
  label,
  disabled,
  isSelected,
  onSelect,
  testID,
}: {
  value: string;
  label: string;
  disabled: boolean;
  isSelected: boolean;
  onSelect: (value: string) => void;
  testID?: string;
}) => {
  const handlePress = useCallback(() => {
    if (!disabled) {
      onSelect(value);
    }
  }, [disabled, onSelect, value]);

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: isSelected, disabled }}
      className={`bg-card flex flex-1 flex-col items-center justify-start gap-2 rounded-lg border-2 py-1 ${
        isSelected ? "border-primary" : "border-transparent"
      } ${disabled ? "opacity-50" : ""}`}
      onPress={handlePress}
      testID={testID}
    >
      <Label
        className="text-center"
        disabled={disabled}
        nativeID={`label-for-${value}`}
        onPress={handlePress}
      >
        {label}
      </Label>
    </Pressable>
  );
};

const GoalOptions = ({
  field: { onChange, value },
}: PlanFieldProps<"goal">) => {
  const { t } = useTranslation();
  // At the accessibility text sizes a tile a row, so no label is squeezed.
  const stacked = useStackedLayout();
  const rows = stacked ? goals.map((goal) => [goal]) : goalRows;

  return (
    <View className="flex flex-col items-stretch justify-stretch gap-4">
      {rows.map((row) => (
        <View
          className="flex flex-row items-stretch justify-stretch gap-4"
          key={row.join(",")}
        >
          {row.map((option) => (
            <RadioGroupItemTileWithIcon
              disabled={false}
              icon={goalSymbol(option)}
              isSelected={option === value}
              key={option}
              label={t(`planner.goal.options.${option}`)}
              onSelect={onChange}
              testID={`goal-${option}`}
              value={option}
            />
          ))}
          {/* A last row short of a tile keeps its tile as wide as the rest. */}
          {stacked || row.length === GOAL_TILES_PER_ROW ? null : (
            <View className="flex-1" />
          )}
        </View>
      ))}
    </View>
  );
};

const ExperienceLevelOptions = ({
  field: { onChange, value },
}: PlanFieldProps<"experience_level">) => {
  const labels = useChoiceLabels();

  return (
    <View className="flex flex-col items-stretch justify-stretch gap-4">
      {experienceLevels.map((option) => (
        <RadioGroupItemWithLabel
          disabled={false}
          disclaimer={labels.experienceLevelDescription(option)}
          isSelected={option === value}
          key={option}
          label={labels.experienceLevel(option)}
          onSelect={onChange}
          testID={`experience-${option}`}
          value={option}
        />
      ))}
    </View>
  );
};

const renderWorkoutDurationField = ({
  field: { onChange, value },
}: PlanFieldProps<"workout_duration">) => (
  <Slider
    max={WORKOUT_DURATION_SLIDER.max}
    min={WORKOUT_DURATION_SLIDER.min}
    onValueChange={onChange}
    step={WORKOUT_DURATION_SLIDER.step}
    testID="workout-duration-slider"
    value={value}
  />
);

const PlaceOptions = ({
  field: { onChange, value },
}: PlanFieldProps<"place">) => {
  const labels = useChoiceLabels();

  return (
    <View className="flex flex-row items-stretch justify-stretch gap-4">
      {places.map((option) => (
        <RadioGroupItemWithLabel
          disabled={false}
          isSelected={option === value}
          key={option}
          label={labels.place(option)}
          onSelect={onChange}
          testID={`place-${option}`}
          value={option}
        />
      ))}
    </View>
  );
};

const renderFrequencyField = ({
  field: { onChange, value },
}: PlanFieldProps<"frequency">) => (
  <View className="flex flex-row items-stretch justify-stretch gap-4">
    {frequencyOptions.map((option) => (
      <RadioGroupItemTile
        disabled={false}
        isSelected={option?.toString() === value?.toString()}
        key={option}
        label={option?.toString()}
        onSelect={onChange}
        testID={`frequency-${option}`}
        value={option?.toString()}
      />
    ))}
  </View>
);

const NoteField = ({
  field: { onChange, value },
  fieldState: { error },
}: PlanFieldProps<"note">) => {
  const { t } = useTranslation();

  return (
    <Textarea
      className="h-48"
      error={error?.message}
      onChangeText={onChange}
      placeholder={t("planner.note.placeholder")}
      value={value}
    />
  );
};

// Controller's render prop must be stable; the fields read their text through
// hooks, so each is a component behind one.
const renderGoalField = (props: PlanFieldProps<"goal">) => (
  <GoalOptions {...props} />
);

const renderExperienceLevelField = (
  props: PlanFieldProps<"experience_level">
) => <ExperienceLevelOptions {...props} />;

const renderPlaceField = (props: PlanFieldProps<"place">) => (
  <PlaceOptions {...props} />
);

const renderNoteField = (props: PlanFieldProps<"note">) => (
  <NoteField {...props} />
);

type PlanField = keyof PlanFormValues;

/**
 * The plan form starts on the User's Training preferences (ADR 0034): from
 * the Profile already read, at once, and from each newer answer as it lands
 * (the first read, or the refresh of one read before a change made through
 * Arnold or elsewhere). It never waits for the Profile: a Profile that can't
 * be read, or none, leaves the form as it starts without one. A Profile
 * landing late fills in only what the User hasn't changed, so it never moves
 * an answer of theirs. Nothing here is saved to the Profile: the form's
 * answers are for this request.
 */
const usePlanFormFromProfile = () => {
  const { data: profile } = useProfileQuery();

  const form = useForm<PlanFormValues>({
    defaultValues: planFormStartOf(trainingPreferencesOf(profile)),
    resolver: zodResolver(formSchema),
  });

  // The Profile the form was last filled in from: the one already read when
  // it opened. A refresh answering the same keeps its object (react-query's
  // structural sharing), so only a changed Profile fills it in again.
  const filledFrom = useRef(profile);
  // The fields the User changed, whatever they picked (a place picked equal
  // to where the form started is still theirs).
  const changedByUser = useRef(new Set<string>());

  useEffect(
    () =>
      form.subscribe({
        callback: ({ name, type }) => {
          // Only a field's own `onChange` is a change; filling in isn't.
          if (name && type === "change") {
            changedByUser.current.add(name);
          }
        },
        formState: { values: true },
      }),
    [form]
  );

  useEffect(() => {
    if (profile === undefined || profile === filledFrom.current) {
      return;
    }

    filledFrom.current = profile;

    const start = planFormStartOf(trainingPreferencesOf(profile));
    const untouched = (field: PlanField) => !changedByUser.current.has(field);

    // A missing answer is left as the form has it.
    if (start.goal && untouched("goal")) {
      form.resetField("goal", { defaultValue: start.goal });
    }

    if (start.experience_level && untouched("experience_level")) {
      form.resetField("experience_level", {
        defaultValue: start.experience_level,
      });
    }

    if (start.frequency !== undefined && untouched("frequency")) {
      form.resetField("frequency", { defaultValue: start.frequency });
    }

    if (untouched("place")) {
      form.resetField("place", { defaultValue: start.place });
    }

    if (untouched("workout_duration")) {
      form.resetField("workout_duration", {
        defaultValue: start.workout_duration,
      });
    }
  }, [form, profile]);

  return form;
};

/** Closes the form without a request. */
const cancel = () => router.back();

const PlannerScreen = () => {
  const form = usePlanFormFromProfile();

  const workoutDuration = useWatch({
    control: form.control,
    name: "workout_duration",
  });

  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  // One request per form: a second tap while it closes sends nothing more.
  const isHandedOver = useRef(false);

  const itemColors = useHeaderItemColors();

  const leftItems = useMemo(
    () => () => [
      {
        ...itemColors.plain,
        label: t("common.cancel"),
        onPress: cancel,
        type: "button" as const,
      },
    ],
    [itemColors, t]
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: t("planner.title"),
          unstable_headerLeftItems: leftItems,
        }}
      />

      <KeyboardAwareScrollView
        bottomOffset={24}
        className="flex-1"
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <ScopedVariables variables={{ "--planner-bottom": insets.bottom }}>
          <View className="p-md flex flex-col items-center justify-center gap-4 pb-(--planner-bottom)">
            <VStack className="w-full items-stretch">
              <View className="flex flex-col items-start justify-start gap-0">
                <H4>{t("planner.goal.title")}</H4>
                <Text variant="muted">{t("planner.goal.question")}</Text>
              </View>

              <Controller
                control={form.control}
                name="goal"
                render={renderGoalField}
              />
              {form.formState.errors.goal ? (
                <ErrorMessage>
                  {form.formState.errors.goal.message}
                </ErrorMessage>
              ) : null}

              <View className="flex flex-col items-start justify-start gap-0">
                <H4>{t("planner.experience.title")}</H4>
                <Text variant="muted">{t("planner.experience.question")}</Text>
              </View>

              <Controller
                control={form.control}
                name="experience_level"
                render={renderExperienceLevelField}
              />
              {form.formState.errors.experience_level ? (
                <ErrorMessage>
                  {form.formState.errors.experience_level.message}
                </ErrorMessage>
              ) : null}

              <View className="flex flex-col items-stretch justify-start gap-0">
                <HStack className="items-center justify-between">
                  <H4>{t("planner.duration.title")}</H4>
                  <Text className="text-primary" variant="muted">
                    {t("planner.duration.minutes", {
                      count: workoutDuration,
                    })}
                  </Text>
                </HStack>
                <Text variant="muted">{t("planner.duration.question")}</Text>
              </View>

              <Controller
                control={form.control}
                name="workout_duration"
                render={renderWorkoutDurationField}
              />
              {form.formState.errors.workout_duration ? (
                <ErrorMessage>
                  {form.formState.errors.workout_duration.message}
                </ErrorMessage>
              ) : null}

              <View className="flex flex-col items-start justify-start gap-0">
                <H4>{t("planner.place.title")}</H4>
                <Text variant="muted">{t("planner.place.question")}</Text>
              </View>

              <Controller
                control={form.control}
                name="place"
                render={renderPlaceField}
              />
              {form.formState.errors.place ? (
                <ErrorMessage>
                  {form.formState.errors.place.message}
                </ErrorMessage>
              ) : null}

              <View className="flex flex-col items-start justify-start gap-0">
                <H4>{t("planner.frequency.title")}</H4>
                <Text variant="muted">{t("planner.frequency.question")}</Text>
              </View>

              <Controller
                control={form.control}
                name="frequency"
                render={renderFrequencyField}
              />
              {form.formState.errors.frequency ? (
                <ErrorMessage>
                  {form.formState.errors.frequency.message}
                </ErrorMessage>
              ) : null}

              <View className="flex flex-col items-start justify-start gap-0">
                <H4>{t("planner.note.title")}</H4>
                <Text variant="muted">{t("planner.note.question")}</Text>
              </View>

              <Controller
                control={form.control}
                name="note"
                render={renderNoteField}
              />

              <View className="flex flex-col items-stretch justify-center gap-2">
                <Button
                  label={t("planner.submit")}
                  onPress={() => {
                    void form.handleSubmit((data) => {
                      if (isHandedOver.current) {
                        return;
                      }

                      isHandedOver.current = true;
                      router.dismissTo(
                        arnoldRequestRoute(planRequestMessage(data, t))
                      );
                    })();
                  }}
                  size="lg"
                />
              </View>
            </VStack>
          </View>
        </ScopedVariables>
      </KeyboardAwareScrollView>
    </>
  );
};

export default PlannerScreen;
