import type { MeasurementSystem } from "@fitme/core";
import {
  formatHeight,
  formatNumber,
  formatWeight,
  spokenUnit,
  weightUnitOf,
} from "@fitme/i18n";

import type { useI18n } from "~/lib/i18n";
import { feetAndInchesOf } from "~/lib/onboarding-body";
import type { BodyQuestion } from "~/lib/onboarding-body";

type I18n = ReturnType<typeof useI18n>;

/** An age, height or weight as a row shows it: `28`, `178 cm`, `5′ 10″`. */
export const shownBodyValue = (
  i18n: I18n,
  question: BodyQuestion,
  value: number,
  system: MeasurementSystem
): string => {
  if (question === "age") {
    return formatNumber(i18n, value);
  }

  return question === "height"
    ? formatHeight(i18n, value, system)
    : formatWeight(i18n, value, system);
};

/**
 * The same as VoiceOver reads it, its unit in full: `28 years old`, `178
 * centimeters`, `5 feet 10 inches`.
 */
export const spokenBodyValue = (
  i18n: I18n,
  question: BodyQuestion,
  value: number,
  system: MeasurementSystem
): string => {
  if (question === "age") {
    return i18n.t("onboarding.questions.age.spokenValue", { count: value });
  }

  if (question === "weight") {
    return spokenUnit(i18n, value, weightUnitOf(system));
  }

  if (system === "metric") {
    return spokenUnit(i18n, value, "cm");
  }

  const { feet, inches } = feetAndInchesOf(value);

  const spokenFeet = i18n.t("onboarding.questions.height.spokenFeet", {
    count: feet,
  });

  return `${spokenFeet} ${spokenUnit(i18n, inches, "in")}`;
};
