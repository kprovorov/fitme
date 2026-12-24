import { ApiError } from "@fitme/api-client";
import type { Gender, MeasurementSystem } from "@fitme/core";
import type { QueryClient } from "@tanstack/react-query";
import { createMutation } from "react-query-kit";

import { useProfileQuery } from "~/hooks/queries/profiles";
import type { Profile } from "~/hooks/queries/profiles";
import { getClerk } from "~/lib/clerk";
import { withProfileChange } from "~/lib/profile-change";
import { publicApi } from "~/lib/public-api";
import {
  NO_TRAINING_PREFERENCES,
  trainingPreferenceChanges,
  trainingPreferencesOf,
} from "~/lib/training-preferences";
import type {
  TrainingPreferenceChanges,
  TrainingPreferences,
} from "~/lib/training-preferences";
import { rememberWriteStarter, seedWriteAnswer } from "~/lib/write-answers";
import type { WriteStarter } from "~/lib/write-answers";

const EDITABLE_FIELDS = ["age", "gender", "height", "weight"] as const;

/**
 * The Profile answers the Profile form edits, each `undefined` while it
 * holds none: a Profile may be saved with answers missing (ADR 0035).
 */
export interface ProfileAnswers {
  age: number | undefined;
  gender: Gender | undefined;
  height: number | undefined;
  weight: number | undefined;
}

/** Every answer, as a new Profile needs them. */
type CompleteAnswers = {
  [Field in keyof ProfileAnswers]-?: NonNullable<ProfileAnswers[Field]>;
};

export type ProfileChanges = Partial<CompleteAnswers> &
  TrainingPreferenceChanges;

/**
 * The answers as a whole Profile needs them, or `null` while one is missing.
 * Only `PUT /v1/profile` creates a Profile, and it takes every answer.
 */
export const completeAnswers = ({
  age,
  gender,
  height,
  weight,
}: ProfileAnswers): CompleteAnswers | null =>
  age === undefined ||
  gender === undefined ||
  height === undefined ||
  weight === undefined
    ? null
    : { age, gender, height, weight };

/**
 * The answers of `values` that differ from the saved `profile`. Unchanged
 * fields are never sent, so a value saved before today's bounds doesn't fail
 * an unrelated edit, and an answer still missing (`undefined` in the form,
 * `null` in the Profile) is never sent either: a given answer can be changed,
 * never cleared.
 */
export const profileChanges = (
  profile: Profile,
  values: ProfileAnswers
): ProfileChanges => {
  const changes: ProfileChanges = {};

  for (const field of EDITABLE_FIELDS) {
    const value = values[field];

    if (value !== undefined && profile[field] !== value) {
      Object.assign(changes, { [field]: value });
    }
  }

  return changes;
};

export interface StoreProfileData extends ProfileAnswers {
  /** Measurement system the weight and height were entered in. */
  measurementSystem: MeasurementSystem;
  /** The saved Profile the form started from, or `null` without one. */
  profile: Profile | null;
  /**
   * The Training preferences as the form holds them (ADR 0034), `null` for
   * one Not Set; left out, the save touches none of them.
   */
  training?: TrainingPreferences;
}

/** A change `PATCH /v1/profile` takes: any answers, the units included. */
export type ProfileChange = ProfileChanges & {
  measurement_system?: MeasurementSystem;
};

/** Changes the saved Profile and answers it as it now is. */
const changeProfile = async (change: ProfileChange): Promise<Profile> => {
  const { data } = await publicApi().PATCH("/v1/profile", { body: change });

  if (!data) {
    throw new ApiError("Public API answered no Profile");
  }

  return data.data;
};

/**
 * Saves the Profile form: without a saved Profile, the whole Profile through
 * `PUT /v1/profile`, which creates it (or replaces one saved meanwhile, so
 * there's never a second one) and needs every answer; with one, only the
 * changed answers through `PATCH /v1/profile` (no request when nothing
 * changed), the way edit-profile and a re-run onboarding alike keep a value
 * saved before today's bounds and an answer still missing. The Training
 * preferences go the same way: a new Profile takes the ones given (one Not
 * Set is left out, so a Profile created meanwhile keeps its own), and a saved
 * one gets the changed ones, `null` clearing one. Answers the saved
 * Profile: the API's answer, or the saved one as it was when nothing
 * changed. A failure rejects with its `ApiError`, and a new Profile missing
 * an answer (which the form never submits) with a plain `Error`, sending
 * nothing.
 */
const saveProfile = async ({
  measurementSystem,
  profile,
  training,
  ...values
}: StoreProfileData): Promise<Profile> => {
  if (!profile) {
    const answers = completeAnswers(values);

    // The form asks for every answer without a saved Profile.
    if (!answers) {
      throw new Error("A new Profile needs every answer");
    }

    const { data } = await publicApi().PUT("/v1/profile", {
      body: {
        ...answers,
        ...trainingPreferenceChanges(NO_TRAINING_PREFERENCES, training ?? {}),
        measurement_system: measurementSystem,
      },
    });

    if (!data) {
      throw new ApiError("Public API answered no Profile");
    }

    return data.data;
  }

  const changes: ProfileChanges = {
    ...profileChanges(profile, values),
    ...trainingPreferenceChanges(
      trainingPreferencesOf(profile),
      training ?? {}
    ),
  };

  if (Object.keys(changes).length === 0) {
    return profile;
  }

  return await changeProfile(changes);
};

/**
 * The Profile query shows a write's answer as is: no second read, unless
 * something newer landed in it since the write started (a unit switch that
 * finished meanwhile), when it's read again instead (`seedWriteAnswer`).
 */
export const seedProfile = (
  client: QueryClient,
  profile: Profile,
  starter: WriteStarter | undefined
) =>
  seedWriteAnswer(client, starter, {
    answer: profile,
    queryKey: useProfileQuery.getKey(),
  });

/** A Profile write's `onMutate`: the starter `seedProfile` checks against. */
export const rememberProfileWrite = (
  _variables: StoreProfileData | ProfileChange | MeasurementSystem | undefined,
  { client }: { client: QueryClient }
) => rememberWriteStarter(client, [useProfileQuery.getKey()]);

/**
 * Onboarding's save: `saveProfile`, whose answer then shows as the Profile.
 * Seeded in the mutation's own `onMutate` and `onSuccess` (a hook-level one
 * would replace it), so a screen passes its `onSuccess` to `mutate`.
 */
export const useStoreProfileMutation = createMutation<
  Profile,
  StoreProfileData,
  Error,
  WriteStarter
>({
  mutationFn: saveProfile,
  onMutate: rememberProfileWrite,
  onSuccess: async (profile, _variables, starter, { client }) => {
    await seedProfile(client, profile, starter);
  },
});

export interface UpdateProfileData extends StoreProfileData {
  /** Clerk's `firstName`, as the User typed it (trimmed). */
  firstName: string;
  /** Clerk's `lastName`, as the User typed it (trimmed). */
  lastName: string;
}

/**
 * Edit-profile's save: `saveProfile`, then the first and last name to Clerk
 * as they are (only while the User who submitted the form is still signed
 * in, and only when one changed); the Profile's answer then shows as the
 * Profile. If the name fails after the Profile was saved, nothing is seeded:
 * the screen reads the Profile again. Seeded in the mutation's own
 * `onMutate` and `onSuccess`, so a screen passes its `onSuccess` to `mutate`.
 */
export const useUpdateProfileMutation = createMutation<
  Profile,
  UpdateProfileData,
  Error,
  WriteStarter
>({
  mutationFn: async ({
    firstName,
    lastName,
    ...data
  }: UpdateProfileData): Promise<Profile> => {
    // The User whose form this is: the name is only ever theirs.
    const { user } = getClerk();
    const saved = await saveProfile(data);

    // The name lives in Clerk, not in the Profile. Signed out (or another
    // User signed in) while the Profile saved: the form's name isn't the
    // current User's, so it's left alone.
    if (
      user &&
      getClerk().user?.id === user.id &&
      (firstName !== (user.firstName ?? "") ||
        lastName !== (user.lastName ?? ""))
    ) {
      await user.update({ firstName, lastName });
    }

    return saved;
  },
  onMutate: rememberProfileWrite,
  onSuccess: async (profile, _variables, starter, { client }) => {
    await seedProfile(client, profile, starter);
  },
});

/**
 * One change of the saved Profile, `PATCH /v1/profile`, whose answer then
 * shows as the Profile. A read that landed meanwhile has the Profile read
 * again instead, and should that read fail too the change, which is saved, is
 * put into the Profile shown, still to be read again. Run one after another
 * by `~/hooks/profile-changes`, never on its own.
 */
export const useChangeProfileMutation = createMutation<
  Profile,
  ProfileChange,
  Error,
  WriteStarter
>({
  mutationFn: changeProfile,
  onMutate: rememberProfileWrite,
  onSuccess: async (profile, change, starter, { client }) => {
    const queryKey = useProfileQuery.getKey();
    const seeded = await seedProfile(client, profile, starter);

    if (
      seeded === "superseded" &&
      client.getQueryState(queryKey)?.isInvalidated
    ) {
      client.setQueryData(
        queryKey,
        (shown: Profile | null | undefined) =>
          shown && withProfileChange(shown, change)
      );
      await client.invalidateQueries({ queryKey, refetchType: "none" });
    }
  },
});
