import {
  feetAndInchesToInches,
  inchesToFeetAndInches,
  MAX_AGE,
  MAX_BODY_DECIMALS,
  MAX_BODY_HEIGHT,
  MAX_BODY_WEIGHT,
  MIN_AGE,
} from "@fitme/core";
import type { Gender, MeasurementSystem } from "@fitme/core";

/**
 * The rules of onboarding's questions about the User's body (project "New
 * onboarding", The questions): where each wheel starts, what it offers and
 * which units it starts in. Pure, so the screens and the summary that opens
 * the wheels again follow the same ones.
 */

/** The questions answered on a wheel. */
export type BodyQuestion = "age" | "height" | "weight";

/** The two units the tabs switch between; `us` and `uk` share imperial. */
export type UnitSystem = "imperial" | "metric";

/** Where the age wheel starts (the spec's 28). */
export const STARTING_AGE = 28;

/**
 * Where the height and weight wheels start, by the gender confirmed before
 * them, in either units: not conversions of each other, but the usual round
 * value in each (5 ft 10 in, not 70.08 in).
 */
const STARTING_BODY: Record<
  Gender,
  Record<UnitSystem, { height: number; weight: number }>
> = {
  female: {
    imperial: { height: 65, weight: 143 },
    metric: { height: 165, weight: 65 },
  },
  male: {
    imperial: { height: 70, weight: 176 },
    metric: { height: 178, weight: 80 },
  },
};

export const unitSystemOf = (system: MeasurementSystem): UnitSystem =>
  system === "metric" ? "metric" : "imperial";

/**
 * Where height or weight starts: by the confirmed gender, the men's values
 * without one, in the units shown.
 */
export const startingBodyValue = (
  question: "height" | "weight",
  gender: Gender | null,
  system: MeasurementSystem
): number => STARTING_BODY[gender ?? "male"][unitSystemOf(system)][question];

/** Regions whose phones measure in US customary units. */
const US_CUSTOMARY_REGIONS = new Set(["LR", "MM", "US"]);

const UNITED_KINGDOM = "GB";

/**
 * The imperial measurement system for the phone's region: `uk` on a phone set
 * to the United Kingdom, `us` anywhere else.
 */
export const imperialSystemFor = (region: string | null): MeasurementSystem =>
  region === UNITED_KINGDOM ? "uk" : "us";

/**
 * The units onboarding starts in, from the phone's region: imperial in the
 * United Kingdom and the US customary regions, metric everywhere else.
 */
export const deviceMeasurementSystem = (
  region: string | null
): MeasurementSystem =>
  region === UNITED_KINGDOM || US_CUSTOMARY_REGIONS.has(region ?? "")
    ? imperialSystemFor(region)
    : "metric";

/**
 * The measurement system a tab picks: metric, or the phone's imperial one,
 * keeping the one already picked when it's imperial too.
 */
export const systemForUnits = (
  units: UnitSystem,
  current: MeasurementSystem,
  region: string | null
): MeasurementSystem => {
  if (units === "metric") {
    return "metric";
  }

  return unitSystemOf(current) === "imperial"
    ? current
    : imperialSystemFor(region);
};

/**
 * Each wheel's whole values, the Profile's bounds: every one the Public API
 * takes can be picked, and none it refuses. Height and weight have the same
 * bounds in either units, so the imperial height wheel's feet and inches add
 * up to 1 to 300 inches.
 */
export const BODY_BOUNDS: Record<BodyQuestion, { max: number; min: number }> = {
  age: { max: MAX_AGE, min: MIN_AGE },
  height: { max: MAX_BODY_HEIGHT, min: 1 },
  weight: { max: MAX_BODY_WEIGHT, min: 1 },
};

// `updateProfile`'s factors (`packages/services/src/profile.ts`).
const INCHES_PER_CM = 0.393701;
const LBS_PER_KG = 2.20462;

/**
 * A height or weight in `from`'s units as it is in `to`'s (`us` and `uk`
 * share theirs), as the API converts it but unrounded, so switching back and
 * forth returns the value picked; held to the Profile's highest, the same
 * number in either units.
 */
export const convertBodyValue = (
  question: "height" | "weight",
  value: number,
  from: MeasurementSystem,
  to: MeasurementSystem
): number => {
  if (unitSystemOf(from) === unitSystemOf(to)) {
    return value;
  }

  const factor = question === "height" ? INCHES_PER_CM : LBS_PER_KG;

  const converted =
    unitSystemOf(to) === "imperial" ? value * factor : value / factor;

  return Math.min(converted, BODY_BOUNDS[question].max);
};

const BODY_SCALE = 10 ** MAX_BODY_DECIMALS;

/** A height or weight at the Profile's decimals. */
export const roundBodyValue = (value: number): number =>
  Math.round(value * BODY_SCALE) / BODY_SCALE;

/** The feet the imperial height wheel offers: 0 to 25 (300 inches). */
export const MAX_FEET = inchesToFeetAndInches(MAX_BODY_HEIGHT).feet;

/**
 * The whole value a wheel shows for an answer: a converted answer keeps its
 * fraction in the draft (so switching units there and back returns it), and
 * the wheel shows it rounded, within the bounds.
 */
export const wheelValue = (question: BodyQuestion, value: number): number => {
  const { max, min } = BODY_BOUNDS[question];

  return Math.min(max, Math.max(min, Math.round(value)));
};

/** A height in inches as the wheel's feet and inches. */
export const feetAndInchesOf = (totalInches: number) =>
  inchesToFeetAndInches(wheelValue("height", totalInches));

/**
 * The height the feet and inches wheels stand on, held to the bounds: 0 ft
 * 0 in is 1 in, and past 25 ft 0 in is 300 in, so the wheels snap back to a
 * height the Profile takes.
 */
export const inchesOf = (feet: number, inches: number): number =>
  wheelValue("height", feetAndInchesToInches(feet, inches));
