import type {
  Equipment,
  ExperienceLevel,
  Gender,
  Goal,
  LegacyEquipment,
  LegacyMuscleGroup,
  MeasurementSystem,
  MovementPattern,
  MuscleGroup,
  Place,
} from "@fitme/core";
import type { TFunction } from "i18next";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { i18n } from "~/lib/i18n";

/**
 * The fixed choices the app shows, each id turned into its label in the App
 * language from the catalogs' `choices` section. Core's English labels are
 * data for the servers; the app never shows them.
 */
export interface ChoiceLabels {
  equipment: (id: Equipment | LegacyEquipment) => string;
  experienceLevel: (id: ExperienceLevel) => string;
  experienceLevelDescription: (id: ExperienceLevel) => string;
  gender: (id: Gender) => string;
  goal: (id: Goal) => string;
  measurementSystem: (id: MeasurementSystem) => string;
  measurementSystemDescription: (id: MeasurementSystem) => string;
  movementPattern: (id: MovementPattern) => string;
  muscleGroup: (id: LegacyMuscleGroup | MuscleGroup) => string;
  place: (id: Place) => string;
  placeDescription: (id: Place) => string;
}

type ChoiceSection = keyof ChoiceLabels;

// i18next reads these inside a key as nesting and namespace separators.
const KEY_SEPARATORS = /[.:]/u;

/**
 * The labels through a `t`. An id the catalogs don't have (a muscle group the
 * Library added after this build) shows as itself, never as a raw key.
 */
export const choiceLabels = (t: TFunction): ChoiceLabels => {
  // SAFETY: section is a fixed choice group, separator-containing ids are rejected,
  // and defaultValue covers ids absent from the typed catalogs.
  const label =
    <S extends ChoiceSection>(section: S) =>
    (id: Parameters<ChoiceLabels[S]>[0]): string =>
      KEY_SEPARATORS.test(id)
        ? id
        : t(`choices.${section}.${id}` as never, { defaultValue: id });

  return {
    equipment: label("equipment"),
    experienceLevel: label("experienceLevel"),
    experienceLevelDescription: label("experienceLevelDescription"),
    gender: label("gender"),
    goal: label("goal"),
    measurementSystem: label("measurementSystem"),
    measurementSystemDescription: label("measurementSystemDescription"),
    movementPattern: label("movementPattern"),
    muscleGroup: label("muscleGroup"),
    place: label("place"),
    placeDescription: label("placeDescription"),
  };
};

/** The fixed choices' labels in the App language, following a change of it. */
export const useChoiceLabels = (): ChoiceLabels => {
  // The app's instance, named so it's started wherever this is rendered.
  const { t } = useTranslation(undefined, { i18n });

  return useMemo(() => choiceLabels(t), [t]);
};
