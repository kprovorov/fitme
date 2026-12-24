import { getWeightLabel } from "@fitme/core/labels";
import { measurementSystems } from "@fitme/core/models";
import type {
  ExperienceLevel,
  Gender,
  Goal,
  MeasurementSystem,
  Place,
} from "@fitme/core/models";
import {
  personalRecords,
  plans,
  profiles,
  routineExerciseSets,
  routineExercises,
  workoutSessionExerciseSets,
  workoutSessionExercises,
  workoutSessions,
  routines,
} from "@fitme/db";
import type { Transaction } from "@fitme/db";
import { and, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

const isKnownSystem = (value: string): value is MeasurementSystem =>
  measurementSystems.some((system) => system === value);

/** Height is stored in cm (metric) or inches (us/uk); weight in kg or lbs. */
const unitsFor = (measurementSystem: string) => {
  const system = isKnownSystem(measurementSystem)
    ? measurementSystem
    : "metric";

  return {
    height: system === "metric" ? "cm" : "in",
    weight: getWeightLabel(system),
  };
};

/** The units every height and weight of a User is stored and shown in. */
export type ProfileUnits = ReturnType<typeof unitsFor>;

/**
 * How the User wants to train (ADR 0034), with the names, lists and bounds a
 * Plan's details have, each `null` until they say. A Plan keeps its own
 * copies: none of these ever changes a Plan or the Weekly goal. Read as
 * stored, plain strings like `gender`: a value outside today's lists is shown
 * as it is rather than dropped.
 */
export interface TrainingPreferences {
  experience_level: string | null;
  frequency: number | null;
  goal: string | null;
  place: string | null;
  /** In minutes. */
  workout_duration: number | null;
}

/**
 * A User's Profile plus its units. Gender, age, height and weight may be
 * empty (ADR 0035), answered as `null`, never `0`.
 *
 * `getProfile` always answers every Training preference; they're optional in
 * the type only so a Profile built by hand before the Public API, MCP and
 * Arnold carried them still type-checks.
 */
export interface ProfileWithUnits extends Partial<TrainingPreferences> {
  age: number | null;
  gender: string | null;
  height: number | null;
  measurement_system: string;
  units: ProfileUnits;
  weight: number | null;
}

/** A numeric column (which arrives as a string) as a number, `null` kept. */
const numericOrNull = (value: string | null) =>
  value === null ? null : Number(value);

/**
 * The User's Profile with its units, in `tx` (from `asUser`), or `null` when
 * they haven't finished onboarding. RLS hides every other User's Profile.
 */
export const getProfile = async (
  tx: Transaction,
  userId: string
): Promise<ProfileWithUnits | null> => {
  const [profile] = await tx
    .select({
      age: profiles.age,
      experienceLevel: profiles.experienceLevel,
      frequency: profiles.frequency,
      gender: profiles.gender,
      goal: profiles.goal,
      height: profiles.height,
      measurementSystem: profiles.measurementSystem,
      place: profiles.place,
      weight: profiles.weight,
      workoutDuration: profiles.workoutDuration,
    })
    .from(profiles)
    .where(eq(profiles.userId, userId));

  if (profile === undefined) {
    return null;
  }

  return {
    age: profile.age,
    experience_level: profile.experienceLevel,
    frequency: profile.frequency,
    gender: profile.gender,
    goal: profile.goal,
    // numeric columns arrive as strings; PostgREST returned numbers
    height: numericOrNull(profile.height),
    measurement_system: profile.measurementSystem,
    place: profile.place,
    units: unitsFor(profile.measurementSystem),
    weight: numericOrNull(profile.weight),
    workout_duration: profile.workoutDuration,
  };
};

/**
 * The units of the User's stored heights and weights, in `tx` (from
 * `asUser`), or `null` without a Profile, and the Profile row share-locked
 * until `tx` ends. Every conversion (`updateProfile`) row-locks the Profile
 * before touching a value, so none commits while `tx` runs: whatever `tx`
 * reads after this is in these units. (Under READ COMMITTED, two plain
 * SELECTs in one transaction can straddle a conversion's commit.)
 */
export const lockProfileUnits = async (
  tx: Transaction,
  userId: string
): Promise<ProfileUnits | null> => {
  const [profile] = await tx
    .select({ measurementSystem: profiles.measurementSystem })
    .from(profiles)
    .where(eq(profiles.userId, userId))
    .for("share");

  return profile === undefined ? null : unitsFor(profile.measurementSystem);
};

/**
 * Training preferences to change: each one given is set, `null` clears it,
 * and one left out stays as it is. Never touches a Plan or the Weekly goal.
 */
export interface TrainingPreferenceChanges {
  experience_level?: ExperienceLevel | null;
  frequency?: number | null;
  goal?: Goal | null;
  place?: Place | null;
  /** In minutes. */
  workout_duration?: number | null;
}

/** Fields of a Profile to change; omitted ones stay as they are. */
export interface ProfileChanges extends TrainingPreferenceChanges {
  age?: number;
  gender?: Gender;
  /** In the unit of the resulting measurement system (cm or in). */
  height?: number;
  /** Converts every stored height and weight of the User to the new system. */
  measurement_system?: MeasurementSystem;
  /** In the unit of the resulting measurement system (kg or lbs). */
  weight?: number;
}

/** The Training preferences `changes` gives, as columns to write. */
const trainingPreferenceColumns = (changes: TrainingPreferenceChanges) => ({
  ...(changes.experience_level !== undefined && {
    experienceLevel: changes.experience_level,
  }),
  ...(changes.frequency !== undefined && { frequency: changes.frequency }),
  ...(changes.goal !== undefined && { goal: changes.goal }),
  ...(changes.place !== undefined && { place: changes.place }),
  ...(changes.workout_duration !== undefined && {
    workoutDuration: changes.workout_duration,
  }),
});

const isImperial = (system: string) => system === "us" || system === "uk";

/**
 * The weight and height factors from `from` to a different system `to`, as
 * SQL so the arithmetic is Postgres numeric (`1.0 / 2.20462` at numeric
 * precision), or `null` between us and uk, which store the same units.
 * Anything stored other than metric converts as imperial.
 */
const conversionFactors = (
  from: string,
  to: MeasurementSystem
): { height: SQL; weight: SQL } | null => {
  if (isImperial(from) && isImperial(to)) {
    return null;
  }

  return from === "metric"
    ? { height: sql`0.393701`, weight: sql`2.20462` }
    : { height: sql`(1.0 / 0.393701)`, weight: sql`(1.0 / 2.20462)` };
};

/** `column` times `factor`, rounded to 2 decimals. */
const converted = (column: AnyPgColumn, factor: SQL) =>
  sql`round(${column} * ${factor}, 2)`;

/**
 * Converts the User's stored weights to another measurement system, in `tx`:
 * their Plans' set targets and their Workout Sessions' recommended and
 * completed weights, and the weights of their Personal records. It finds Workout Sessions by their own `user_id`, so a
 * session whose Routine is gone (its Plan's Routines replaced) is converted
 * too.
 */
const convertStoredWeights = async (
  tx: Transaction,
  userId: string,
  weightFactor: SQL
) => {
  await tx
    .update(routineExerciseSets)
    .set({
      weightRecommended: converted(
        routineExerciseSets.weightRecommended,
        weightFactor
      ),
    })
    .where(
      inArray(
        routineExerciseSets.routineExerciseId,
        tx
          .select({ id: routineExercises.id })
          .from(routineExercises)
          .innerJoin(routines, eq(routines.id, routineExercises.routineId))
          .innerJoin(plans, eq(plans.id, routines.planId))
          .where(eq(plans.userId, userId))
      )
    );
  await tx
    .update(workoutSessionExerciseSets)
    .set({
      weightCompleted: converted(
        workoutSessionExerciseSets.weightCompleted,
        weightFactor
      ),
      weightRecommended: converted(
        workoutSessionExerciseSets.weightRecommended,
        weightFactor
      ),
    })
    .where(
      and(
        or(
          isNotNull(workoutSessionExerciseSets.weightRecommended),
          isNotNull(workoutSessionExerciseSets.weightCompleted)
        ),
        inArray(
          workoutSessionExerciseSets.workoutSessionExerciseId,
          tx
            .select({ id: workoutSessionExercises.id })
            .from(workoutSessionExercises)
            .innerJoin(
              workoutSessions,
              eq(workoutSessions.id, workoutSessionExercises.workoutSessionId)
            )
            .where(eq(workoutSessions.userId, userId))
        )
      )
    );
  // Earned Personal records keep their meaning in the new unit: converted
  // like the weights they were earned with, never added or removed (ADR 0015)
  await tx
    .update(personalRecords)
    .set({ weight: converted(personalRecords.weight, weightFactor) })
    .where(eq(personalRecords.userId, userId));
};

/**
 * Changes the User's Profile in `tx` (from `asUser`) and returns it with its
 * units, or `null` without changing anything when they have no Profile.
 *
 * A new measurement system first converts every stored height and weight of
 * the User (the Profile's, their Plans' and their Workout Sessions'): metric
 * <-> us/uk multiplies by 2.20462 (kg -> lbs) and 0.393701 (cm -> in) or
 * divides by them, rounded to 2 decimals; us <-> uk only changes the system. The given height and weight
 * are then written as they are, in the new system's units. Everything commits
 * with `tx`, so a failure partway leaves nothing changed.
 *
 * Running the same changes again gives the same Profile: the User is already
 * on the new system, so nothing is converted twice.
 */
export const updateProfile = async (
  tx: Transaction,
  userId: string,
  changes: ProfileChanges
): Promise<ProfileWithUnits | null> => {
  const { measurement_system: newSystem } = changes;

  if (newSystem !== undefined && !isKnownSystem(newSystem)) {
    throw new Error(`Invalid measurement system: ${String(newSystem)}`);
  }

  // A no-op UPDATE: row-locks the Profile (taking the table lock the writes
  // below take, so it queues cleanly behind deleteUserData) and reads its
  // system after any concurrent conversion committed, so two conversions
  // never both apply.
  const [current] = await tx
    .update(profiles)
    .set({ measurementSystem: sql`${profiles.measurementSystem}` })
    .where(eq(profiles.userId, userId))
    .returning({ measurementSystem: profiles.measurementSystem });

  if (current === undefined) {
    return null;
  }

  if (newSystem !== undefined && newSystem !== current.measurementSystem) {
    const factors = conversionFactors(current.measurementSystem, newSystem);
    await tx
      .update(profiles)
      .set({
        measurementSystem: newSystem,
        ...(factors && {
          height: converted(profiles.height, factors.height),
          weight: converted(profiles.weight, factors.weight),
        }),
      })
      .where(eq(profiles.userId, userId));

    if (factors) {
      await convertStoredWeights(tx, userId, factors.weight);
    }
  }

  const { age, gender, height, weight } = changes;

  const fields = {
    ...(age !== undefined && { age }),
    ...(gender !== undefined && { gender }),
    ...(height !== undefined && { height: String(height) }),
    ...(weight !== undefined && { weight: String(weight) }),
    ...trainingPreferenceColumns(changes),
  };

  if (Object.keys(fields).length > 0) {
    await tx.update(profiles).set(fields).where(eq(profiles.userId, userId));
  }

  return await getProfile(tx, userId);
};

/**
 * A whole Profile: every field given but the Training preferences, which a
 * new Profile leaves empty and an existing one keeps when left out, so an
 * older build never clears one.
 */
export type WholeProfile = Required<
  Omit<ProfileChanges, keyof TrainingPreferenceChanges>
> &
  TrainingPreferenceChanges;

/**
 * Creates the User's Profile in `tx` (from `asUser`), or replaces the one
 * they have exactly as `updateProfile` with every field given would: a new
 * measurement system first converts every stored height and weight of the
 * User, then the given height and weight are written as they are. Answers
 * whether it created the Profile, and the Profile with its units.
 *
 * A User without a Profile logged every weight in kilograms, so creating
 * their first Profile in us or uk converts their stored weights from metric
 * (Plan set targets, Workout Session weights, Personal records), with the
 * given height and weight saved as they are. Only the call that inserted the
 * Profile converts, so a repeat or a concurrent first call converts nothing
 * more.
 *
 * The insert comes first and does nothing on a conflict, so two concurrent
 * first calls never both create one: the second waits for the first to
 * commit, then replaces it. Running it again gives the same Profile.
 */
export const replaceProfile = async (
  tx: Transaction,
  userId: string,
  profile: WholeProfile
): Promise<{ created: boolean; profile: ProfileWithUnits }> => {
  if (!isKnownSystem(profile.measurement_system)) {
    throw new Error(
      `Invalid measurement system: ${String(profile.measurement_system)}`
    );
  }

  const inserted = await tx
    .insert(profiles)
    .values({
      age: profile.age,
      gender: profile.gender,
      height: String(profile.height),
      measurementSystem: profile.measurement_system,
      userId,
      weight: String(profile.weight),
      ...trainingPreferenceColumns(profile),
    })
    .onConflictDoNothing({ target: profiles.userId })
    .returning({ id: profiles.id });

  const created = inserted.length > 0;

  // Without a Profile every weight was shown and logged in kilograms, so a
  // first Profile in us or uk converts what's stored, as a change of system
  // does. The new Profile's own height and weight are in its units already.
  if (created && profile.measurement_system !== "metric") {
    const factors = conversionFactors("metric", profile.measurement_system);

    if (factors) {
      await convertStoredWeights(tx, userId, factors.weight);
    }
  }

  const replaced = created
    ? await getProfile(tx, userId)
    : await updateProfile(tx, userId, profile);

  if (!replaced) {
    // The insert found a Profile, or made one: only RLS hiding it gets here.
    throw new Error("The Profile written isn't readable");
  }

  return { created, profile: replaced };
};
