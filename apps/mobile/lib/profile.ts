import { genders, measurementSystems } from "@fitme/core";
import type { Gender, MeasurementSystem } from "@fitme/core";

/**
 * The fields of a Profile from `GET /v1/profile` (or a write's answer) that
 * the API types as plain strings.
 */
interface ProfileChoices {
  /** `null` while the User hasn't given it (ADR 0035). */
  gender: string | null;
  measurement_system: string;
}

// SAFETY: measurementSystems contains only string literals; the widened view stays readonly.
const isMeasurementSystem = (value: string): value is MeasurementSystem =>
  (measurementSystems as readonly string[]).includes(value);

// SAFETY: genders contains only string literals; the widened view stays readonly.
const isGender = (value: string): value is Gender =>
  (genders as readonly string[]).includes(value);

/**
 * The Profile's measurement system; without a Profile, or with a system the
 * app doesn't know, metric, as the services count it.
 */
export const measurementSystemOf = (
  profile: Pick<ProfileChoices, "measurement_system"> | null | undefined
): MeasurementSystem =>
  profile && isMeasurementSystem(profile.measurement_system)
    ? profile.measurement_system
    : "metric";

/**
 * The unit the User's weights are stored and typed in, which the API types
 * as a plain string: `lbs` for an imperial Profile, `kg` for a metric one
 * and for a User who hasn't got a Profile yet.
 */
export const weightUnitOf = (
  profile: { units: { weight: string } } | null | undefined
): "kg" | "lbs" => (profile?.units.weight === "lbs" ? "lbs" : "kg");

/**
 * The Profile's gender, or `undefined` without one the app knows (none given
 * included).
 */
export const genderOf = (
  profile: Pick<ProfileChoices, "gender"> | null | undefined
): Gender | undefined =>
  profile?.gender && isGender(profile.gender) ? profile.gender : undefined;
