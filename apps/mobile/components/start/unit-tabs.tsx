import { unitName } from "@fitme/i18n";
import { useTranslation } from "react-i18next";

import { Tabs } from "~/components/ui/tabs";
import { useI18n } from "~/lib/i18n";
import type { UnitSystem } from "~/lib/onboarding-body";

interface UnitTabsProps {
  onChange: (units: UnitSystem) => void;
  /** Which tabs: height's (`cm` / `ft, in`) or weight's (`kg` / `lbs`). */
  question: "height" | "weight";
  units: UnitSystem;
}

/**
 * Onboarding's unit tabs (Figma's Onboarding / Unit Tabs), under the caption
 * of height and weight: the native segmented control, metric or imperial.
 * They're one setting for both screens, so either switches both. VoiceOver
 * reads each tab's units in full ("Feet and inches").
 */
export const UnitTabs = ({ onChange, question, units }: UnitTabsProps) => {
  const { t } = useTranslation();
  const i18n = useI18n();

  const options =
    question === "height"
      ? [
          {
            accessibilityLabel: t("onboarding.questions.units.spoken.cm"),
            label: unitName(i18n, "cm"),
            value: "metric" as const,
          },
          {
            accessibilityLabel: t(
              "onboarding.questions.units.spoken.feetInches"
            ),
            label: t("onboarding.questions.units.feetInches"),
            value: "imperial" as const,
          },
        ]
      : [
          {
            accessibilityLabel: t("onboarding.questions.units.spoken.kg"),
            label: unitName(i18n, "kg"),
            value: "metric" as const,
          },
          {
            accessibilityLabel: t("onboarding.questions.units.spoken.lbs"),
            label: unitName(i18n, "lbs"),
            value: "imperial" as const,
          },
        ];

  return (
    <Tabs<UnitSystem>
      onValueChange={onChange}
      options={options}
      testID={`${question}-unit-tabs`}
      value={units}
    />
  );
};
