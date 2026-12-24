import type { ProfileChange } from "~/hooks/mutations/profiles";
import type { Profile } from "~/hooks/queries/profiles";
import {
  convertBodyValue,
  roundBodyValue,
  unitSystemOf,
} from "~/lib/onboarding-body";
import { measurementSystemOf } from "~/lib/profile";

/**
 * The Profile as `change` leaves it once `PATCH /v1/profile` has saved it: a
 * change of units converts the height and weight already there first, as the
 * API does (an empty one stays empty), then the answers given are put in, in
 * the new units. So a screen shows a change at once, and what the API answers
 * is what it showed.
 */
export const withProfileChange = (
  profile: Profile,
  { measurement_system: system, ...answers }: ProfileChange
): Profile => {
  const from = measurementSystemOf(profile);

  if (system === undefined || unitSystemOf(system) === unitSystemOf(from)) {
    return {
      ...profile,
      ...answers,
      measurement_system: system ?? profile.measurement_system,
    };
  }

  const convert = (question: "height" | "weight") => {
    const value = profile[question];

    return value === null
      ? null
      : roundBodyValue(convertBodyValue(question, value, from, system));
  };

  return {
    ...profile,
    height: convert("height"),
    weight: convert("weight"),
    ...answers,
    measurement_system: system,
    units:
      system === "metric"
        ? { height: "cm", weight: "kg" }
        : { height: "in", weight: "lbs" },
  };
};
