import { useAuth } from "@clerk/expo";
import type { MeasurementSystem } from "@fitme/core";
import { useLocales } from "expo-localization";
import { useSyncExternalStore } from "react";

import {
  deviceMeasurementSystem,
  startingBodyValue,
  systemForUnits,
  unitSystemOf,
  wheelValue,
} from "~/lib/onboarding-body";
import type { UnitSystem } from "~/lib/onboarding-body";
import {
  onboardingDraftIn,
  onboardingDraftSnapshot,
  subscribeToOnboardingDraft,
  updateOnboardingDraft,
  withAnswer,
  withMeasurementSystem,
} from "~/lib/onboarding-draft";

type MeasuredQuestion = "height" | "weight";

interface BodyAnswerState {
  /**
   * Confirms the whole value the wheel shows, as Continue does: a converted
   * answer's fraction is never saved as a number the User didn't see.
   */
  confirm: () => void;
  /** Picks `value` in the units shown, kept in the draft unconfirmed. */
  pick: (value: number) => void;
  /**
   * What the wheel stands on, in the units shown: what the draft holds, else
   * the starting value for the gender confirmed before.
   */
  picked: number;
  /** The units shown, the Profile's measurement system. */
  system: MeasurementSystem;
  /** Switches both height and weight to `units`, converting what's picked. */
  switchUnits: (units: UnitSystem) => void;
  /** The tab shown as picked. */
  units: UnitSystem;
}

/**
 * Height's or weight's answer in the onboarding draft, read live: switching
 * units on one screen shows on the other still mounted under it, and a
 * gender changed later moves the starting value of a screen not answered yet.
 * The units are one setting for both, the draft's measurement system, else
 * the phone's region's; a height or weight is written with the units it's in,
 * and opening the screen writes nothing.
 */
export const useBodyAnswer = (question: MeasuredQuestion): BodyAnswerState => {
  const owner = useAuth().userId ?? null;
  const region = useLocales()[0]?.regionCode ?? null;

  const snapshot = useSyncExternalStore(
    subscribeToOnboardingDraft,
    onboardingDraftSnapshot
  );

  const draft = onboardingDraftIn(snapshot, owner);
  const system = draft?.measurementSystem ?? deviceMeasurementSystem(region);

  const picked =
    draft?.answers[question]?.picked ??
    startingBodyValue(
      question,
      draft?.answers.gender?.confirmed ?? null,
      system
    );

  const write = (value: number, confirmed: boolean) => {
    updateOnboardingDraft(owner, (current) =>
      withAnswer(
        { ...current, measurementSystem: current.measurementSystem ?? system },
        question,
        value,
        { confirmed }
      )
    );
  };

  const switchUnits = (units: UnitSystem) => {
    const next = systemForUnits(units, system, region);

    if (next === system) {
      return;
    }

    updateOnboardingDraft(owner, (current) =>
      withMeasurementSystem(
        { ...current, measurementSystem: current.measurementSystem ?? system },
        next
      )
    );
  };

  return {
    confirm: () => write(wheelValue(question, picked), true),
    pick: (value) => write(value, false),
    picked,
    switchUnits,
    system,
    units: unitSystemOf(system),
  };
};
