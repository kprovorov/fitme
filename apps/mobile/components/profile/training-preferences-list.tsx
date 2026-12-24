import {
  experienceLevels,
  goals,
  MAX_FREQUENCY,
  MIN_FREQUENCY,
  places,
  range,
} from "@fitme/core";
import { formatNumber } from "@fitme/i18n";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { SymbolImage } from "~/components/symbol-image";
import { DropdownMenu } from "~/components/ui/dropdown-menu";
import type { DropdownMenuItem } from "~/components/ui/dropdown-menu";
import { ListSection } from "~/components/ui/list-row";
import { Separator } from "~/components/ui/separator";
import { Text } from "~/components/ui/text";
import { useStackedLayout } from "~/hooks/stacked-layout";
import { useChoiceLabels } from "~/lib/choices";
import { useI18n } from "~/lib/i18n";
import {
  isExperienceLevel,
  isGoal,
  isPlace,
  TRAINING_PREFERENCES,
  WORKOUT_DURATION_OPTIONS,
} from "~/lib/training-preferences";
import type {
  TrainingPreference,
  TrainingPreferences,
} from "~/lib/training-preferences";
import { cn } from "~/lib/utils";

/** One Training preference's row: what it shows, says and offers. */
interface PreferenceRow {
  /** The menu's choices, the current one checked. */
  items: DropdownMenuItem[];
  label: string;
  /** Numbers are in mono, as Figma draws them. */
  numeric: boolean;
  /** What VoiceOver reads (units spelled out), `undefined` while Not Set. */
  spokenValue: string | undefined;
  /** What the row shows, `undefined` while Not Set. */
  value: string | undefined;
}

type ChangePreference = <F extends TrainingPreference>(
  field: F,
  value: TrainingPreferences[F]
) => void;

/**
 * Each preference's row, in the App language. A saved value a menu doesn't
 * offer (a 50-minute workout Arnold saved, a goal a newer API answers) shows
 * as it is, with nothing checked.
 */
const usePreferenceRows = (
  values: TrainingPreferences,
  onChange: ChangePreference
): Record<TrainingPreference, PreferenceRow> => {
  const { t } = useTranslation();
  const i18n = useI18n();
  const labels = useChoiceLabels();

  const minutes = (count: number) =>
    t("plannedRoutine.durationMinutes", { minutes: count });

  const { experience_level: level, frequency, goal, place } = values;
  const duration = values.workout_duration;

  let goalText: string | undefined;

  if (goal !== null) {
    goalText = isGoal(goal) ? labels.goal(goal) : goal;
  }

  let levelText: string | undefined;

  if (level !== null) {
    levelText = isExperienceLevel(level)
      ? labels.experienceLevel(level)
      : level;
  }

  let placeText: string | undefined;

  if (place !== null) {
    placeText = isPlace(place) ? labels.place(place) : place;
  }

  const frequencyText =
    frequency === null ? undefined : formatNumber(i18n, frequency);

  return {
    experience_level: {
      items: experienceLevels.map((id) => ({
        checked: level === id,
        id,
        label: labels.experienceLevel(id),
        onPress: () => onChange("experience_level", id),
      })),
      label: t("planner.experience.title"),
      numeric: false,
      spokenValue: levelText,
      value: levelText,
    },
    frequency: {
      items: range(MIN_FREQUENCY, MAX_FREQUENCY).map((count) => ({
        checked: frequency === count,
        id: `${count}`,
        label: formatNumber(i18n, count),
        onPress: () => onChange("frequency", count),
      })),
      label: t("profileForm.training.daysAWeek"),
      numeric: true,
      spokenValue: frequencyText,
      value: frequencyText,
    },
    goal: {
      items: goals.map((id) => ({
        checked: goal === id,
        id,
        label: labels.goal(id),
        onPress: () => onChange("goal", id),
      })),
      label: t("planner.goal.title"),
      numeric: false,
      spokenValue: goalText,
      value: goalText,
    },
    place: {
      items: places.map((id) => ({
        checked: place === id,
        id,
        label: labels.place(id),
        onPress: () => onChange("place", id),
      })),
      label: t("planner.place.title"),
      numeric: false,
      spokenValue: placeText,
      value: placeText,
    },
    workout_duration: {
      items: WORKOUT_DURATION_OPTIONS.map((count) => ({
        checked: duration === count,
        id: `${count}`,
        label: minutes(count),
        onPress: () => onChange("workout_duration", count),
      })),
      label: t("planner.duration.title"),
      numeric: true,
      spokenValue:
        duration === null
          ? undefined
          : t("counts.minutes", { count: duration }),
      value: duration === null ? undefined : minutes(duration),
    },
  };
};

interface TrainingPreferencesListProps {
  /**
   * Offers Not Set at the end of every menu, which clears the answer (Edit
   * Profile); without it an answer can only be changed (the onboarding
   * summary).
   */
  clearable?: boolean;
  onChange: ChangePreference;
  values: TrainingPreferences;
}

/**
 * The User's Training preferences (ADR 0034) as a Training list (Figma's
 * Edit Profile / Training, Onboarding v2): goal, experience, days a week,
 * workout duration and place, each a row with its label, its value (Not Set
 * while empty) and an up-down chevron, opening the native menu over itself
 * with a checkmark on the current answer. It only shows and reports picks:
 * the screen holds the values and saves them.
 */
export const TrainingPreferencesList = ({
  clearable = false,
  onChange,
  values,
}: TrainingPreferencesListProps) => {
  const { t } = useTranslation();
  const rows = usePreferenceRows(values, onChange);
  const stacked = useStackedLayout();
  const notSet = t("profileForm.notSet");

  return (
    <ListSection title={t("profileForm.training.title")}>
      {TRAINING_PREFERENCES.map((field, index) => {
        const { items, label, numeric, spokenValue, value } = rows[field];

        return (
          <View key={field}>
            {/* The row is drawn here and the menu laid over it, so its
                layout (large text included) is React Native's alone. The
                menu reads the label and value as one; the drawn text would
                otherwise be read again on its own. */}
            <View
              accessibilityElementsHidden
              className="pl-sm"
              importantForAccessibility="no-hide-descendants"
            >
              {index > 0 ? <Separator /> : null}
              <View className="gap-xs pr-sm min-h-11 flex-row items-center py-2.5">
                {/* Side by side, each wrapping in its own share of the
                    row; stacked at the accessibility text sizes. */}
                <View
                  className={cn(
                    "gap-xs flex-1",
                    stacked ? "flex-col" : "flex-row items-center"
                  )}
                >
                  <Text
                    className={cn(
                      "text-body text-muted-foreground",
                      !stacked && "flex-1"
                    )}
                  >
                    {label}
                  </Text>
                  <Text
                    className={cn(
                      "text-right",
                      stacked ? "self-end" : "max-w-1/2",
                      value === undefined && "text-body text-muted-foreground",
                      value !== undefined &&
                        (numeric
                          ? "text-mono-body-semibold text-foreground"
                          : "text-body-emphasized text-foreground")
                    )}
                    testID={`training-${field}-value`}
                  >
                    {value ?? notSet}
                  </Text>
                </View>
                <SymbolImage
                  className="text-footnote text-muted-foreground shrink-0"
                  name="chevron.up.chevron.down"
                />
              </View>
            </View>
            <DropdownMenu
              accessibilityHint={t("profileForm.training.menuHint")}
              accessibilityLabel={label}
              accessibilityValue={spokenValue ?? notSet}
              className="absolute inset-0"
              fill
              items={
                clearable
                  ? [
                      ...items,
                      {
                        checked: values[field] === null,
                        id: "not-set",
                        label: notSet,
                        onPress: () => onChange(field, null),
                        startsSection: true,
                      },
                    ]
                  : items
              }
              testID={`training-${field}-menu`}
            />
          </View>
        );
      })}
    </ListSection>
  );
};
