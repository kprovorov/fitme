import {
  experienceLevels,
  goals,
  MAX_FREQUENCY,
  MIN_FREQUENCY,
  places,
  range,
} from "@fitme/core";
import { formatCount, formatNumber } from "@fitme/i18n";
import { useTranslation } from "react-i18next";

import { AnswerMenuRow } from "~/components/profile/answer-row";
import type { DropdownMenuItem } from "~/components/ui/dropdown-menu";
import { ListSection } from "~/components/ui/list-row";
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

  const { frequency, workout_duration: duration } = values;

  /**
   * A row choosing one of a fixed list: its value by its label, or as it is
   * when the list doesn't have it.
   */
  const choiceRow = <
    F extends "experience_level" | "goal" | "place",
    T extends string,
  >(
    field: F,
    ids: readonly T[],
    isChoice: (value: string) => value is T,
    labelOf: (id: T) => string,
    label: string
  ): PreferenceRow => {
    const current = values[field];
    let text: string | undefined;

    if (current !== null) {
      text = isChoice(current) ? labelOf(current) : current;
    }

    return {
      items: ids.map((id) => ({
        checked: current === id,
        id,
        label: labelOf(id),
        onPress: () => onChange(field, id),
      })),
      label,
      numeric: false,
      spokenValue: text,
      value: text,
    };
  };

  const frequencyText =
    frequency === null ? undefined : formatNumber(i18n, frequency);

  return {
    experience_level: choiceRow(
      "experience_level",
      experienceLevels,
      isExperienceLevel,
      labels.experienceLevel,
      t("planner.experience.title")
    ),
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
    goal: choiceRow(
      "goal",
      goals,
      isGoal,
      labels.goal,
      t("planner.goal.title")
    ),
    place: choiceRow(
      "place",
      places,
      isPlace,
      labels.place,
      t("planner.place.title")
    ),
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
        duration === null ? undefined : formatCount(i18n, "minutes", duration),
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

  return (
    <ListSection title={t("profileForm.training.title")}>
      {TRAINING_PREFERENCES.map((field, index) => {
        const { items, label, numeric, spokenValue, value } = rows[field];

        return (
          <AnswerMenuRow
            items={
              clearable
                ? [
                    ...items,
                    {
                      checked: values[field] === null,
                      id: "not-set",
                      label: t("profileForm.notSet"),
                      onPress: () => onChange(field, null),
                      startsSection: true,
                    },
                  ]
                : items
            }
            key={field}
            label={label}
            numeric={numeric}
            separator={index > 0}
            spokenValue={spokenValue}
            testID={`training-${field}`}
            value={value}
          />
        );
      })}
    </ListSection>
  );
};
