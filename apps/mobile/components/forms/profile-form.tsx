import {
  feetAndInchesToInches,
  genders,
  inchesToFeetAndInches,
  MAX_AGE,
  MAX_BODY_DECIMALS,
  MAX_BODY_HEIGHT,
  MAX_BODY_WEIGHT,
  MIN_AGE,
  range,
} from "@fitme/core";
import type { MeasurementSystem } from "@fitme/core";
import { formatHeight, formatUnit, formatWeight } from "@fitme/i18n";
import { zodResolver } from "@hookform/resolvers/zod";
import { Stack } from "expo-router";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import type { ReactNode, RefObject } from "react";
import { Controller, useController, useForm, useWatch } from "react-hook-form";
import type {
  Control,
  ControllerRenderProps,
  PathValue,
  Resolver,
  UseFormSetValue,
} from "react-hook-form";
import { useTranslation } from "react-i18next";
import {
  Keyboard,
  Pressable,
  ScrollView,
  Text as NativeText,
  View,
} from "react-native";
import type { ScrollViewInstance, ViewInstance } from "react-native";
import Animated, {
  useAnimatedStyle,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { SFSymbol } from "sf-symbols-typescript";
import { ScopedVariables } from "uniwind";
import { z } from "zod";

import { TrainingPreferencesList } from "~/components/profile/training-preferences-list";
import { Button } from "~/components/ui/button";
import { ErrorMessage } from "~/components/ui/error-message";
import { GenderSwitch } from "~/components/ui/gender-switch";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Picker } from "~/components/ui/picker";
import { Separator } from "~/components/ui/separator";
import { Text } from "~/components/ui/text";
import { H4 } from "~/components/ui/typography";
import { VStack } from "~/components/ui/vstack";
import { numberInRange } from "~/lib/form-schemas";
import { i18n as appI18n, useI18n } from "~/lib/i18n";
import {
  TRAINING_PREFERENCES,
  trainingPreferencesOf,
} from "~/lib/training-preferences";
import type {
  TrainingPreference,
  TrainingPreferences,
} from "~/lib/training-preferences";
import { cn } from "~/lib/utils";

type ProfileField = "age" | "weight" | "height";

const PROFILE_FIELDS: ProfileField[] = ["age", "weight", "height"];

/** Height of the wheel picker drawer when expanded. */
const WHEEL_HEIGHT = 200;

/** Long enough for the wheel's drawer (150 ms) to have opened. */
const WHEEL_SETTLED_MS = 200;

/** Long enough for an error under a field to have laid out. */
const ERROR_SETTLED_MS = 50;

/** Space kept between a revealed field and the Save bar. */
const REVEAL_MARGIN = 16;

/** Values the wheels open on for a field that isn't set yet (`wheelStart`). */
const DEFAULT_AGE = 25;
const DEFAULT_WEIGHT_KG = 80;
const DEFAULT_WEIGHT_LBS = 176;
const DEFAULT_HEIGHT_CM = 176;

/** 5 ft. */
const DEFAULT_HEIGHT_INCHES = 60;

/** The number `field`'s wheel opens on while the field is empty, in the Profile's units. */
const wheelStart = (
  field: ProfileField,
  measurementSystem: MeasurementSystem
): number => {
  if (field === "age") {
    return DEFAULT_AGE;
  }

  const isMetric = measurementSystem === "metric";

  if (field === "weight") {
    return isMetric ? DEFAULT_WEIGHT_KG : DEFAULT_WEIGHT_LBS;
  }

  return isMetric ? DEFAULT_HEIGHT_CM : DEFAULT_HEIGHT_INCHES;
};

/** Whether a field has no value yet. */
const isEmpty = (value: number | null | undefined) =>
  value === undefined || value === null;

/** The smallest height or weight step: at most `MAX_BODY_DECIMALS` decimals. */
const BODY_STEP = 10 ** -MAX_BODY_DECIMALS;

/** The longest first or last name the form takes. */
const MAX_NAME_LENGTH = 50;

// Every message is read when the form validates, so it's in the App language
// of that moment.
const ageRequired = () => appI18n.t("profileForm.errors.ageRequired");
const heightRequired = () => appI18n.t("profileForm.errors.heightRequired");
const weightRequired = () => appI18n.t("profileForm.errors.weightRequired");

const bodyValue = (max: number, requiredMessage: () => string) =>
  numberInRange(1, max, requiredMessage).multipleOf(BODY_STEP, {
    error: () =>
      appI18n.t("profileForm.errors.tooManyDecimals", {
        max: MAX_BODY_DECIMALS,
      }),
  });

const ageSchema = numberInRange(MIN_AGE, MAX_AGE, ageRequired);

/**
 * A first or last name, trimmed, at most `MAX_NAME_LENGTH` characters. A name
 * the User had can't be cleared, but one Clerk never had (registration keeps
 * a one-word name as the first name alone) may stay empty, so it never
 * blocks an unrelated edit. Only rendered (and therefore only set) with
 * `showNames`.
 */
const nameSchema = (
  saved: string | undefined,
  requiredMessage: () => string,
  tooLongMessage: () => string
) =>
  z
    .string()
    .trim()
    .max(MAX_NAME_LENGTH, { error: tooLongMessage })
    .optional()
    .superRefine((value, ctx) => {
      if (value === "" && (saved ?? "").trim() !== "") {
        ctx.addIssue({ code: "custom", message: requiredMessage() });
      }
    });

const heightSchema = bodyValue(MAX_BODY_HEIGHT, heightRequired);
const weightSchema = bodyValue(MAX_BODY_WEIGHT, weightRequired);

/**
 * `schema`, except that the `saved` value passes as it is: only what the User
 * changes is sent (edit-profile), so a value saved before today's bounds
 * never blocks an unrelated edit.
 */
const orSaved = (
  schema: typeof ageSchema,
  saved: number | undefined,
  requiredMessage: () => string
) =>
  saved === undefined
    ? schema
    : z.coerce
        .number<number>({ error: requiredMessage })
        .superRefine((value, ctx) => {
          if (value === saved) {
            return;
          }

          for (const issue of schema.safeParse(value).error?.issues ?? []) {
            ctx.addIssue({ code: "custom", message: issue.message });
          }
        });

/**
 * `schema` when the answer is required; otherwise also no answer at all
 * (`undefined`), while one given is still held to `schema` (ADR 0035).
 */
const answer = <T,>(
  schema: z.ZodType<T, T>,
  isRequired: boolean
): z.ZodType<T | undefined, T | undefined> =>
  isRequired ? schema : schema.optional();

/**
 * A Training preference as the form holds it: `null` while Not Set, and
 * whatever was saved, so a value no menu offers (a 50-minute workout) never
 * blocks an unrelated edit. The menus only offer what the API takes.
 */
const trainingText = z.string().nullable().optional();
const trainingNumber = z.number().nullable().optional();

/**
 * The Public API's Profile bounds (`@fitme/core`), so a value the form takes
 * is never refused after submit; a saved value passes unchanged. Heights and
 * weights start at 1, where the wheels do (the API takes anything above 0).
 * Gender, age, height and weight are required only with `answersRequired`;
 * without it, one left empty stays empty.
 */
const profileFormSchema = (
  saved: {
    age?: number;
    firstName?: string;
    height?: number;
    lastName?: string;
    weight?: number;
  },
  answersRequired: boolean
) =>
  z.object({
    age: answer(orSaved(ageSchema, saved.age, ageRequired), answersRequired),
    firstName: nameSchema(
      saved.firstName,
      () => appI18n.t("profileForm.errors.firstNameRequired"),
      () =>
        appI18n.t("profileForm.errors.firstNameTooLong", {
          max: MAX_NAME_LENGTH,
        })
    ),
    gender: answer(
      z.enum(genders, {
        error: () => appI18n.t("profileForm.errors.genderRequired"),
      }),
      answersRequired
    ),
    height: answer(
      orSaved(heightSchema, saved.height, heightRequired),
      answersRequired
    ),
    lastName: nameSchema(
      saved.lastName,
      () => appI18n.t("profileForm.errors.lastNameRequired"),
      () =>
        appI18n.t("profileForm.errors.lastNameTooLong", {
          max: MAX_NAME_LENGTH,
        })
    ),
    weight: answer(
      orSaved(weightSchema, saved.weight, weightRequired),
      answersRequired
    ),
    // The Training preferences (ADR 0034), only shown with `showTraining`.
    experience_level: trainingText,
    frequency: trainingNumber,
    goal: trainingText,
    place: trainingText,
    workout_duration: trainingNumber,
  });

export type ProfileFormValues = z.infer<ReturnType<typeof profileFormSchema>>;

export interface ProfileFormProps {
  /**
   * Whether gender, age, height and weight must all be given (onboarding, and
   * a User with no Profile yet, since only a whole Profile can be created).
   * Without it (Edit Profile over a saved Profile, ADR 0035), an empty answer
   * may stay empty: Save works while answers are missing, and opening a
   * wheel on one stores nothing. Done takes the number the wheel shows;
   * closing it any other way without a pick keeps the answer empty.
   */
  answersRequired?: boolean;
  defaultValues: Partial<ProfileFormValues>;
  /** Rendered below the fields, e.g. a request error. */
  footer?: ReactNode;
  heading?: ReactNode;
  /** Overrides the submit button loading state, e.g. with a mutation's `isPending`. */
  isSubmitting?: boolean;
  /**
   * `rows` (onboarding): age, weight and height as rows of one card under a
   * heading. `fields` (Edit Profile): every value under its own label, in a
   * field like an `Input`, with its error under it.
   */
  layout?: "fields" | "rows";
  measurementSystem: MeasurementSystem;
  onSubmit: (values: ProfileFormValues) => void | Promise<void>;
  /** Disables the submit button until a value differs from `defaultValues`. */
  requireChange?: boolean;
  /** Renders First Name and Last Name inputs above the other fields. */
  showNames?: boolean;
  /**
   * Renders the Training list under Height (Edit Profile), each preference's
   * menu with Not Set; its values start from `defaultValues` and are
   * submitted with the rest.
   */
  showTraining?: boolean;
  submitLabel: string;
  submitSystemImage?: SFSymbol;
  submitTestID?: string;
}

const renderGenderField = ({
  field: { onChange, value },
}: {
  field: ControllerRenderProps<ProfileFormValues, "gender">;
}) => <GenderSwitch onValueChange={onChange} value={value} />;

interface ParameterRowProps {
  field: ProfileField;
  hasError: boolean;
  isFocused: boolean;
  label: string;
  onPress: (field: ProfileField) => void;
  /** Formatted value, or `undefined` when not set yet. */
  value?: string;
}

const ParameterRow = ({
  field,
  hasError,
  isFocused,
  label,
  onPress,
  value,
}: ParameterRowProps) => {
  const { t } = useTranslation();
  const handlePress = useCallback(() => onPress(field), [field, onPress]);

  return (
    <Pressable onPress={handlePress}>
      <View className="flex w-full flex-row items-center justify-between gap-4 p-3">
        <Text>{label}</Text>
        <NativeText
          className={cn(
            "text-body web:select-text",
            isFocused && "text-primary",
            !isFocused && hasError && "text-destructive",
            !isFocused && !hasError && "text-muted-foreground"
          )}
        >
          {value ?? t("profileForm.notSet")}
        </NativeText>
      </View>
    </Pressable>
  );
};

interface ParameterFieldProps extends Omit<ParameterRowProps, "hasError"> {
  /** The field's error, shown under it. */
  error?: string;
  /** The field's view (with its error), to measure where it is on screen. */
  onView: (field: ProfileField, view: ViewInstance | null) => void;
}

/**
 * A value under its label in a field drawn like an `Input`: pressing it opens
 * the value's wheel. The stroke is `ring` while its wheel is open and
 * `destructive` with an error, which wins, as an `Input`'s does.
 */
const ParameterField = ({
  error,
  field,
  isFocused,
  label,
  onPress,
  onView,
  value,
}: ParameterFieldProps) => {
  const { t } = useTranslation();
  const handlePress = useCallback(() => onPress(field), [field, onPress]);

  const handleRef = useCallback(
    (view: ViewInstance | null) => onView(field, view),
    [field, onView]
  );

  let stroke = "border-input";

  if (error) {
    stroke = "border-destructive";
  } else if (isFocused) {
    stroke = "border-ring";
  }

  return (
    <View className="flex flex-col items-stretch gap-2" ref={handleRef}>
      {/* The field below carries this name for VoiceOver. */}
      <Label accessibilityElementsHidden importantForAccessibility="no">
        {label}
      </Label>
      <Pressable
        accessibilityHint={error}
        accessibilityLabel={label}
        accessibilityRole="button"
        accessibilityState={{ expanded: isFocused }}
        accessibilityValue={{ text: value ?? t("profileForm.notSet") }}
        className={cn(
          "border-continuous px-sm min-h-12 justify-center rounded-lg border",
          stroke
        )}
        onPress={handlePress}
        testID={`profile-${field}-field`}
      >
        <NativeText
          className={cn(
            "text-body",
            value === undefined ? "text-muted-foreground" : "text-foreground"
          )}
        >
          {value ?? t("profileForm.notSet")}
        </NativeText>
      </Pressable>
      {error ? <ErrorMessage>{error}</ErrorMessage> : null}
    </View>
  );
};

interface NameFieldProps {
  control: Control<ProfileFormValues>;
  disabled: boolean;
  name: "firstName" | "lastName";
  /** Closes an open wheel as the keyboard comes up. */
  onFocus: () => void;
}

const NAME_FIELDS = {
  firstName: {
    autoComplete: "given-name",
    labelKey: "profileForm.firstName",
    testID: "edit-profile-first-name-input",
    textContentType: "givenName",
  },
  lastName: {
    autoComplete: "family-name",
    labelKey: "profileForm.lastName",
    testID: "edit-profile-last-name-input",
    textContentType: "familyName",
  },
} as const;

/** First Name or Last Name under its label, with its error under it. */
const NameField = ({ control, disabled, name, onFocus }: NameFieldProps) => {
  const { t } = useTranslation();

  const { autoComplete, labelKey, testID, textContentType } = NAME_FIELDS[name];

  const label = t(labelKey);

  const {
    field: { onBlur, onChange, value },
    fieldState: { error },
  } = useController({ control, name });

  return (
    <View className="flex flex-col items-stretch justify-center gap-2">
      {/* The field below carries this name for VoiceOver. */}
      <Label accessibilityElementsHidden importantForAccessibility="no">
        {label}
      </Label>
      <Input
        accessibilityLabel={label}
        autoCapitalize="words"
        autoComplete={autoComplete}
        editable={!disabled}
        error={error?.message}
        maxLength={MAX_NAME_LENGTH}
        onBlur={onBlur}
        onChangeText={onChange}
        onFocus={onFocus}
        placeholder={label}
        testID={testID}
        textContentType={textContentType}
        value={value}
      />
    </View>
  );
};

interface ParametersProps {
  errors: Partial<Record<ProfileField, string>>;
  focused: ProfileField | null;
  labels: Record<ProfileField, string>;
  onPress: (field: ProfileField) => void;
  onView: (field: ProfileField, view: ViewInstance | null) => void;
  values: Record<ProfileField, string | undefined>;
}

/** Age, weight and height as labelled fields, each with its error (Edit Profile). */
const ParameterFields = ({
  errors,
  focused,
  labels,
  onPress,
  onView,
  values,
}: ParametersProps) =>
  PROFILE_FIELDS.map((field) => (
    <ParameterField
      error={errors[field]}
      field={field}
      isFocused={focused === field}
      key={field}
      label={labels[field]}
      onPress={onPress}
      onView={onView}
      value={values[field]}
    />
  ));

/**
 * Age, weight and height as rows of one card under the Personal Parameters
 * heading, the errors under the heading (onboarding).
 */
const ParameterRows = ({
  errors,
  focused,
  labels,
  onPress,
  values,
}: ParametersProps) => {
  const { t } = useTranslation();

  return (
    <View className="flex flex-col items-stretch justify-center gap-2">
      <View className="flex flex-col items-start justify-start gap-0">
        <H4>{t("profileForm.parameters")}</H4>
        {PROFILE_FIELDS.map((field) => (
          <VStack key={field}>
            {errors[field] ? (
              <ErrorMessage>{errors[field]}</ErrorMessage>
            ) : null}
          </VStack>
        ))}
      </View>

      <View className="bg-card flex flex-col items-stretch justify-center gap-0 rounded-lg">
        {PROFILE_FIELDS.map((field, index) => (
          <Fragment key={field}>
            {index > 0 ? <Separator /> : null}
            <ParameterRow
              field={field}
              hasError={!!errors[field]}
              isFocused={focused === field}
              label={labels[field]}
              onPress={onPress}
              value={values[field]}
            />
          </Fragment>
        ))}
      </View>
    </View>
  );
};

interface ParameterWheelProps {
  control: Control<ProfileFormValues>;
  field: ProfileField;
  /**
   * Whether the wheel stores the value it opens on for an empty field (see
   * `useWheelValue`): only where every answer is required.
   */
  fillsEmpty: boolean;
  measurementSystem: MeasurementSystem;
  /** Called after the field value changes, e.g. to re-validate it. */
  onChange: () => void;
}

type WheelProps = Omit<ParameterWheelProps, "field">;

/**
 * A wheel's field value and setter. The native wheel only reports a selection
 * the User scrolls to, so where every answer is required (`fillsEmpty`) an
 * unset field gets the default the wheel opens on as soon as it mounts, and
 * the User can take it as it is. Where an answer may stay empty, the wheel
 * opens on the default without storing it: only a value the User picks, or
 * confirms with the header's Done (`handleDone`), is kept, so closing it any
 * other way without a pick leaves the answer empty (ADR 0035). A stored value
 * is never overwritten.
 */
const useWheelValue = (
  { control, fillsEmpty, onChange }: Omit<WheelProps, "measurementSystem">,
  name: ProfileField,
  defaultValue: number
): [number, (value: number) => void] => {
  const {
    field: { onChange: setFieldValue, value },
  } = useController({ control, name });

  const setValue = useCallback(
    (v: number) => {
      setFieldValue(v);
      onChange();
    },
    [onChange, setFieldValue]
  );

  const isUnset = isEmpty(value);

  useEffect(() => {
    if (fillsEmpty && isUnset) {
      setValue(defaultValue);
    }
  }, [defaultValue, fillsEmpty, isUnset, setValue]);

  return [value ?? defaultValue, setValue];
};

const AgeWheel = ({ measurementSystem, ...props }: WheelProps) => {
  const [value, setAge] = useWheelValue(
    props,
    "age",
    wheelStart("age", measurementSystem)
  );

  return (
    <Picker
      onValueChange={setAge}
      options={range(MIN_AGE, MAX_AGE).map((i) => ({
        label: `${i}`,
        value: i,
      }))}
      value={Math.round(value)}
      variant="wheel"
    />
  );
};

const WeightWheel = ({ measurementSystem, ...props }: WheelProps) => {
  const i18n = useI18n();
  const isMetric = measurementSystem === "metric";

  const [value, setWeight] = useWheelValue(
    props,
    "weight",
    wheelStart("weight", measurementSystem)
  );

  // Up to 1000 labels, each through the catalog: built once per language
  // and system, not on every value change.
  const options = useMemo(
    () =>
      range(1, isMetric ? 454 : 1000).map((i) => ({
        label: formatWeight(i18n, i, measurementSystem),
        value: i,
      })),
    [i18n, isMetric, measurementSystem]
  );

  return (
    <Picker
      onValueChange={setWeight}
      options={options}
      value={Math.round(value)}
      variant="wheel"
    />
  );
};

const HeightWheel = ({ measurementSystem, ...props }: WheelProps) => {
  const i18n = useI18n();
  const { t } = useTranslation();
  const isMetric = measurementSystem === "metric";

  const [value, setHeight] = useWheelValue(
    props,
    "height",
    wheelStart("height", measurementSystem)
  );

  const { feet, inches } = inchesToFeetAndInches(value);

  const handleFeetChange = useCallback(
    (v: number) => setHeight(feetAndInchesToInches(v, inches)),
    [inches, setHeight]
  );

  const handleInchesChange = useCallback(
    (v: number) => setHeight(feetAndInchesToInches(feet, v)),
    [feet, setHeight]
  );

  if (isMetric) {
    return (
      <Picker
        onValueChange={setHeight}
        options={range(30, 275).map((i) => ({
          label: formatUnit(i18n, i, "cm"),
          value: i,
        }))}
        value={Math.round(value)}
        variant="wheel"
      />
    );
  }

  return (
    <>
      <Picker
        onValueChange={handleFeetChange}
        options={range(1, 9).map((i) => ({
          label: t("profileForm.feet", { count: i }),
          value: i,
        }))}
        value={feet}
        variant="wheel"
      />
      <Picker
        onValueChange={handleInchesChange}
        options={range(0, 11).map((i) => ({
          label: t("profileForm.inches", { count: i }),
          value: i,
        }))}
        value={inches}
        variant="wheel"
      />
    </>
  );
};

/**
 * Wheel picker(s) for a single profile parameter. Stored values may be
 * fractional after a measurement system conversion, so the wheels show the
 * nearest whole value while the form keeps the stored value until changed.
 */
const ParameterWheel = ({ field, ...props }: ParameterWheelProps) => {
  if (field === "age") {
    return <AgeWheel {...props} />;
  }

  if (field === "weight") {
    return <WeightWheel {...props} />;
  }

  return <HeightWheel {...props} />;
};

/** Each parameter's label and its value as the form shows it (`undefined` while unset). */
const useParameterTexts = (
  control: Control<ProfileFormValues>,
  measurementSystem: MeasurementSystem
) => {
  const i18n = useI18n();
  const { t } = useTranslation();

  const [age, weight, height] = useWatch({
    control,
    name: ["age", "weight", "height"],
  });

  const values: Record<ProfileField, string | undefined> = {
    age: age ? t("profileForm.ageValue", { count: age }) : undefined,
    height: height ? formatHeight(i18n, height, measurementSystem) : undefined,
    weight: weight ? formatWeight(i18n, weight, measurementSystem) : undefined,
  };

  const labels: Record<ProfileField, string> = {
    age: t("profileForm.age"),
    height: t("profileForm.height"),
    weight: t("profileForm.weight"),
  };

  return { labels, values };
};

/**
 * Gender under its label (`fields`) or heading (`rows`), with its error under
 * the switch or the heading.
 */
const GenderField = ({
  control,
  error,
  isFields,
}: {
  control: Control<ProfileFormValues>;
  error: string | undefined;
  isFields: boolean;
}) => {
  const { t } = useTranslation();

  return (
    <View className="flex flex-col items-stretch justify-center gap-2">
      <View className="flex flex-col items-start justify-start gap-0">
        {isFields ? (
          <Label>{t("profileForm.gender")}</Label>
        ) : (
          <H4>{t("profileForm.gender")}</H4>
        )}
        {!isFields && error ? <ErrorMessage>{error}</ErrorMessage> : null}
      </View>

      <Controller control={control} name="gender" render={renderGenderField} />

      {isFields && error ? <ErrorMessage>{error}</ErrorMessage> : null}
    </View>
  );
};

/**
 * The Training list over the form's five Training preferences: a pick sets
 * its field, and one back to the saved answer leaves the form unchanged.
 */
const TrainingSection = ({
  control,
  setValue,
}: {
  control: Control<ProfileFormValues>;
  setValue: UseFormSetValue<ProfileFormValues>;
}) => {
  const [goal, experienceLevel, frequency, workoutDuration, place] = useWatch({
    control,
    name: TRAINING_PREFERENCES,
  });

  const handleChange = useCallback(
    <F extends TrainingPreference>(field: F, value: TrainingPreferences[F]) => {
      // SAFETY: the form holds each Training preference as the Profile does
      // (`trainingText` / `trainingNumber`), so `value` is that field's type.
      setValue(field, value as PathValue<ProfileFormValues, F>, {
        shouldDirty: true,
      });
    },
    [setValue]
  );

  return (
    <TrainingPreferencesList
      clearable
      onChange={handleChange}
      values={trainingPreferencesOf({
        experience_level: experienceLevel,
        frequency,
        goal,
        place,
        workout_duration: workoutDuration,
      })}
    />
  );
};

/**
 * Scrolls a labelled field up until all of it (its error included) shows
 * above the Save bar (`fields` layout); otherwise, to the end of the form.
 * Everything is measured where it is on screen: the field, the Save bar, the
 * scroll view's frame (`viewportRef`, a plain View around it) and the form's
 * content (`contentRef`), whose distance from that frame is how far the form
 * is scrolled, the header's inset included. `revealField(field, delayMs)`
 * waits for the layout to settle first, and a newer reveal or leaving the
 * Screen cancels one still waiting.
 */
const useRevealField = (
  layout: "fields" | "rows",
  scrollViewRef: RefObject<ScrollViewInstance | null>
) => {
  const fieldViews = useRef<Partial<Record<ProfileField, ViewInstance | null>>>(
    {}
  );

  const footerRef = useRef<ViewInstance>(null);
  const viewportRef = useRef<ViewInstance>(null);
  const contentRef = useRef<ViewInstance>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
      }
    },
    []
  );

  const handleFieldView = useCallback(
    (field: ProfileField, view: ViewInstance | null) => {
      fieldViews.current[field] = view;
    },
    []
  );

  const reveal = useCallback(
    (field?: ProfileField) => {
      const view = field ? fieldViews.current[field] : undefined;
      const footer = footerRef.current;
      const viewport = viewportRef.current;
      const content = contentRef.current;
      const scrollView = scrollViewRef.current;

      if (layout !== "fields" || !view || !footer || !viewport || !content) {
        scrollView?.scrollToEnd({ animated: true });

        return;
      }

      viewport.measureInWindow((_x, viewportTop) => {
        content.measureInWindow((_contentX, contentTop) => {
          footer.measureInWindow((_footerX, footerTop) => {
            view.measureInWindow((_fieldX, fieldTop, _width, fieldHeight) => {
              const overflow =
                fieldTop + fieldHeight + REVEAL_MARGIN - footerTop;

              if (overflow > 0) {
                scrollView?.scrollTo({
                  animated: true,
                  y: viewportTop - contentTop + overflow,
                });
              }
            });
          });
        });
      });
    },
    [layout, scrollViewRef]
  );

  const revealField = useCallback(
    (field: ProfileField | undefined, delayMs: number) => {
      if (timer.current) {
        clearTimeout(timer.current);
      }

      timer.current = setTimeout(() => {
        timer.current = null;
        reveal(field);
      }, delayMs);
    },
    [reveal]
  );

  return { contentRef, footerRef, handleFieldView, revealField, viewportRef };
};

const ProfileForm = ({
  answersRequired = true,
  defaultValues,
  footer,
  heading,
  isSubmitting,
  layout = "rows",
  measurementSystem,
  onSubmit,
  requireChange = false,
  showNames = false,
  showTraining = false,
  submitLabel,
  submitSystemImage,
  submitTestID,
}: ProfileFormProps) => {
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();

  // The saved values the form starts from, and whether answers are required;
  // later changes to either don't reset the form (Edit Profile goes back once
  // a save lands, so a Profile it creates never meets this form again).
  const [resolver] = useReducer(
    (initialResolver: Resolver<ProfileFormValues>) => initialResolver,
    defaultValues,
    (savedValues) =>
      zodResolver(profileFormSchema(savedValues, answersRequired))
  );

  const form = useForm<ProfileFormValues>({
    defaultValues,
    resolver,
  });

  const scrollViewRef = useRef<ScrollViewInstance>(null);

  const [fieldFocused, setFieldFocused] = useState<ProfileField | null>(null);

  const [activeWheel, setActiveWheel] = useState<ProfileField | null>(null);

  const [showWheel, setShowWheel] = useState(false);

  const animatedStyle = useAnimatedStyle(() => ({
    height: withTiming(showWheel ? WHEEL_HEIGHT : 0, { duration: 150 }),
  }));

  const { contentRef, footerRef, handleFieldView, revealField, viewportRef } =
    useRevealField(layout, scrollViewRef);

  const toggleWheel = useCallback(
    (show: boolean, field?: ProfileField) => {
      setShowWheel(show);

      if (show) {
        // Once the wheel has opened and the scroll view has shrunk for it.
        revealField(field, WHEEL_SETTLED_MS);
      }
    },
    [revealField]
  );

  const toggleField = useCallback(
    (field: ProfileField) => {
      Keyboard.dismiss();

      if (fieldFocused === field) {
        toggleWheel(false);
        setFieldFocused(null);
      } else {
        toggleWheel(true, field);
        setFieldFocused(field);
        setActiveWheel(field);
      }
    },
    [fieldFocused, toggleWheel]
  );

  const handleBackgroundPress = useCallback(() => {
    Keyboard.dismiss();

    if (fieldFocused) {
      toggleWheel(false);
      setFieldFocused(null);
    }
  }, [fieldFocused, toggleWheel]);

  const handleNameFocus = useCallback(() => {
    toggleWheel(false);
    setFieldFocused(null);
  }, [toggleWheel]);

  // Done confirms the number the wheel shows, as Continue does on an
  // onboarding question (ADR 0035), so an empty field takes it. A field with a
  // value keeps it: the wheel may show it rounded.
  const handleDone = useCallback(() => {
    if (fieldFocused && isEmpty(form.getValues(fieldFocused))) {
      form.setValue(fieldFocused, wheelStart(fieldFocused, measurementSystem), {
        shouldDirty: true,
        shouldValidate: true,
      });
    }

    toggleWheel(false);
    setFieldFocused(null);
  }, [fieldFocused, form, measurementSystem, toggleWheel]);

  const isFormSubmitting = isSubmitting ?? form.formState.isSubmitting;

  // Re-validate the field after the wheel changes its value.
  const handleWheelChange = useCallback(() => {
    if (activeWheel) {
      void form.trigger(activeWheel);
    }
  }, [activeWheel, form]);

  const { labels, values } = useParameterTexts(form.control, measurementSystem);

  const parameters: ParametersProps = {
    errors: {
      age: form.formState.errors.age?.message,
      height: form.formState.errors.height?.message,
      weight: form.formState.errors.weight?.message,
    },
    focused: fieldFocused,
    labels,
    onView: handleFieldView,
    onPress: toggleField,
    values,
  };

  const isFields = layout === "fields";
  const isUnchanged = requireChange && !form.formState.isDirty;

  return (
    <>
      <Stack.Screen
        options={{
          unstable_headerRightItems: () =>
            showWheel
              ? [
                  {
                    label: t("profileForm.done"),
                    onPress: handleDone,
                    type: "button",
                  },
                ]
              : [],
        }}
      />
      <View className="flex-1" ref={viewportRef}>
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          ref={scrollViewRef}
          showsVerticalScrollIndicator={false}
        >
          {/* Tap-outside-to-dismiss only; keep the fields individually accessible */}
          <Pressable
            accessible={false}
            onPress={handleBackgroundPress}
            className="w-full flex-1"
          >
            <View
              className={cn(
                "flex flex-col items-stretch justify-center",
                isFields ? "gap-sm p-sm" : "gap-8 p-6"
              )}
              ref={contentRef}
            >
              {heading}

              {showNames ? (
                <>
                  <NameField
                    control={form.control}
                    disabled={isFormSubmitting}
                    name="firstName"
                    onFocus={handleNameFocus}
                  />
                  <NameField
                    control={form.control}
                    disabled={isFormSubmitting}
                    name="lastName"
                    onFocus={handleNameFocus}
                  />
                </>
              ) : null}

              <GenderField
                control={form.control}
                error={form.formState.errors.gender?.message}
                isFields={isFields}
              />

              {isFields ? (
                <ParameterFields {...parameters} />
              ) : (
                <ParameterRows {...parameters} />
              )}

              {showTraining ? (
                <TrainingSection
                  control={form.control}
                  setValue={form.setValue}
                />
              ) : null}

              {footer}
            </View>
          </Pressable>
        </ScrollView>
      </View>

      <ScopedVariables
        variables={{ "--profile-footer-bottom": Math.max(24, insets.bottom) }}
      >
        <View
          ref={footerRef}
          className={cn(
            "flex flex-col items-stretch justify-center gap-1",
            isFields ? "p-sm" : "p-6",
            "pb-(--profile-footer-bottom)"
          )}
        >
          <Button
            icon={submitSystemImage}
            iconPosition="trailing"
            disabled={isUnchanged}
            isLoading={isFormSubmitting}
            label={submitLabel}
            onPress={() => {
              void form.handleSubmit(onSubmit, (errors) => {
                // A field's error can sit under the Save bar: show the first.
                const field = PROFILE_FIELDS.find((name) => errors[name]);

                if (field && isFields) {
                  // Once the error under it has laid out.
                  revealField(field, ERROR_SETTLED_MS);
                }
              })();
            }}
            size="lg"
            testID={submitTestID}
          />
        </View>
      </ScopedVariables>
      <Animated.View className="overflow-hidden" style={[animatedStyle]}>
        <View className="flex flex-1 flex-row items-stretch justify-stretch gap-0 px-4">
          {activeWheel ? (
            // Remount per field: a reused native wheel keeps the previous selection
            <ParameterWheel
              control={form.control}
              field={activeWheel}
              fillsEmpty={answersRequired}
              key={activeWheel}
              measurementSystem={measurementSystem}
              onChange={handleWheelChange}
            />
          ) : null}
        </View>
      </Animated.View>
    </>
  );
};

export default ProfileForm;
