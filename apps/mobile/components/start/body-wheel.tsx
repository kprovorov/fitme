import { range } from "@fitme/core";
import type { MeasurementSystem } from "@fitme/core";
import { formatNumber, formatUnit, spokenUnit, unitName } from "@fitme/i18n";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Picker } from "~/components/ui/picker";
import { useI18n } from "~/lib/i18n";
import {
  BODY_BOUNDS,
  feetAndInchesOf,
  inchesOf,
  MAX_FEET,
  wheelValue,
} from "~/lib/onboarding-body";
import type { BodyQuestion } from "~/lib/onboarding-body";

/** Figma's wheel: 312 pt tall, the selection band in its middle. */
const WHEEL_CLASS = "h-78 flex-1";

/** The inches a foot holds, 0 to 11. */
const INCHES = range(0, 11);

/** The feet the imperial wheel offers, 0 to 25. */
const FEET = range(0, MAX_FEET);

interface BodyWheelProps {
  /** Called with a whole value the wheel moved to, in the units shown. */
  onChange: (value: number) => void;
  question: BodyQuestion;
  /** The units height and weight are shown in. */
  system: MeasurementSystem;
  /** What it stands on: the draft's value, which a conversion may leave fractional. */
  value: number;
}

/**
 * The wheel of one of onboarding's body questions (Figma's Onboarding v2 /
 * Age, Height and Weight): the native wheel across the screen, each row a
 * number with its unit, from the Profile's lowest whole value to its
 * highest. Height in imperial is two wheels, feet and inches, that add up
 * to a height the Profile takes. VoiceOver reads each wheel's value with its
 * unit in full ("5 feet 10 inches") and moves it a row at a time. The
 * summary opens the same wheel again.
 */
export const BodyWheel = ({
  onChange,
  question,
  system,
  value,
}: BodyWheelProps) => {
  const { t } = useTranslation();
  const i18n = useI18n();
  const shown = wheelValue(question, value);
  const { max, min } = BODY_BOUNDS[question];

  // A wheel reports where it stands as it mounts and after its value
  // changes: only a move to another whole value is a pick, so a converted
  // answer's fraction stays in the draft until the User moves it.
  const move = (next: number) => {
    if (next !== shown) {
      onChange(next);
    }
  };

  if (question === "height" && system !== "metric") {
    const { feet, inches } = feetAndInchesOf(value);

    const spoken = `${t("onboarding.questions.height.spokenFeet", {
      count: feet,
    })} ${spokenUnit(i18n, inches, "in")}`;

    return (
      <View className="flex-row">
        <Picker
          accessibilityLabel={t("onboarding.questions.height.feetLabel")}
          accessibilityValue={spoken}
          className={WHEEL_CLASS}
          onValueChange={(next: number) => move(inchesOf(next, inches))}
          options={FEET.map((count) => ({
            label: `${formatNumber(i18n, count)} ${t("onboarding.questions.height.feetUnit")}`,
            value: count,
          }))}
          testID="height-feet-wheel"
          value={feet}
          variant="wheel"
        />
        <Picker
          accessibilityLabel={t("onboarding.questions.height.inchesLabel")}
          accessibilityValue={spoken}
          className={WHEEL_CLASS}
          onValueChange={(next: number) => move(inchesOf(feet, next))}
          options={INCHES.map((count) => ({
            label: `${formatNumber(i18n, count)} ${unitName(i18n, "in")}`,
            value: count,
          }))}
          testID="height-inches-wheel"
          value={inches}
          variant="wheel"
        />
      </View>
    );
  }

  const labelOf = (count: number): string => {
    if (question === "age") {
      return `${formatNumber(i18n, count)} ${t("onboarding.questions.age.unit", { count })}`;
    }

    if (question === "height") {
      return formatUnit(i18n, count, "cm");
    }

    return formatUnit(i18n, count, system === "metric" ? "kg" : "lbs");
  };

  const spokenOf = (count: number): string => {
    if (question === "age") {
      return t("onboarding.questions.age.spokenValue", { count });
    }

    if (question === "height") {
      return spokenUnit(i18n, count, "cm");
    }

    return spokenUnit(i18n, count, system === "metric" ? "kg" : "lbs");
  };

  return (
    <View className="flex-row">
      <Picker
        accessibilityLabel={t(`onboarding.questions.${question}.title`)}
        accessibilityValue={spokenOf(shown)}
        className={WHEEL_CLASS}
        onValueChange={move}
        options={range(min, max).map((count) => ({
          label: labelOf(count),
          value: count,
        }))}
        testID={`${question}-wheel`}
        value={shown}
        variant="wheel"
      />
    </View>
  );
};
