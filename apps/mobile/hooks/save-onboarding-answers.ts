import { rateLimitedFor } from "@fitme/api-client";
import * as Sentry from "@sentry/react-native";
import { useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { useLocales } from "expo-localization";
import { useCallback, useEffect, useRef, useState } from "react";

import { useStoreProfileMutation } from "~/hooks/mutations/profiles";
import type { StoreProfileData } from "~/hooks/mutations/profiles";
import { useProfileQuery } from "~/hooks/queries/profiles";
import type { Profile } from "~/hooks/queries/profiles";
import { analytics } from "~/lib/analytics";
import { getClerk } from "~/lib/clerk";
import { leaveForWorkoutTab } from "~/lib/leave-for-workout-tab";
import { markOnboardingSeen } from "~/lib/onboarding";
import { deviceMeasurementSystem } from "~/lib/onboarding-body";
import {
  forgetOnboardingDraft,
  readOnboardingDraft,
} from "~/lib/onboarding-draft";
import {
  onboardingProfileOf,
  profileFilledProperties,
} from "~/lib/onboarding-profile";

/**
 * Where the save stands: under way, or stopped on a failed read of the
 * Profile or a failed save, each with its error for the screen to say.
 */
export type SaveOnboardingAnswers =
  | { readonly status: "working" }
  | {
      readonly error: Error;
      readonly status: "failed";
      readonly step: "read" | "save";
    };

const WORKING: SaveOnboardingAnswers = { status: "working" };

/** A 429 is the User's to wait out, not a bug. */
const report = (error: unknown) => {
  if (rateLimitedFor(error) === null) {
    Sentry.captureException(error);
  }
};

const asError = (error: unknown) =>
  error instanceof Error ? error : new Error(String(error));

interface SaveRun {
  readonly queryClient: QueryClient;
  readonly region: string | null;
  readonly storeProfile: (data: StoreProfileData) => Promise<Profile>;
  readonly userId: string;
}

/**
 * One run of the save, outside React: answers the failure to show, or none
 * when it went on to the Workout tab or stopped for another User.
 */
const saveOnboardingAnswers = async ({
  queryClient,
  region,
  storeProfile,
  userId,
}: SaveRun): Promise<SaveOnboardingAnswers | null> => {
  const isStillTheirs = () => getClerk().user?.id === userId;

  const fail = (
    step: "read" | "save",
    error: unknown
  ): SaveOnboardingAnswers | null => {
    report(error);

    return isStillTheirs()
      ? { error: asError(error), status: "failed", step }
      : null;
  };

  let profile: Profile | null;

  try {
    // oxlint-disable-next-line typescript/no-deprecated -- This explicit read must skip whatever the cache holds.
    profile = await queryClient.fetchQuery({
      ...useProfileQuery.getFetchOptions(),
      staleTime: 0,
    });
  } catch (error) {
    return fail("read", error);
  }

  if (!isStillTheirs()) {
    return null;
  }

  if (profile !== null) {
    if (readOnboardingDraft(userId) !== null) {
      forgetOnboardingDraft();
    }

    markOnboardingSeen(userId);
    leaveForWorkoutTab();

    return null;
  }

  const answers = onboardingProfileOf(
    readOnboardingDraft(userId),
    deviceMeasurementSystem(region)
  );

  if (answers === null) {
    leaveForWorkoutTab();

    return null;
  }

  const { measurementSystem, ...given } = answers;

  try {
    await storeProfile({
      age: given.age,
      gender: given.gender,
      height: given.height,
      measurementSystem,
      profile: null,
      training: {
        experience_level: given.experience_level ?? null,
        frequency: given.frequency ?? null,
        goal: given.goal ?? null,
        place: given.place ?? null,
        workout_duration: given.workout_duration ?? null,
      },
      weight: given.weight,
    });
  } catch (error) {
    return fail("save", error);
  }

  if (!isStillTheirs()) {
    return null;
  }

  markOnboardingSeen(userId);
  forgetOnboardingDraft();
  void analytics.send("Profile Filled", profileFilledProperties(answers));
  leaveForWorkoutTab();

  return null;
};

/**
 * Onboarding's answers saved to the new User's Profile once they have an
 * account (project "New onboarding", Answers before there is an account),
 * then on to the Workout tab. Whether there is a Profile is read first,
 * fresh: a failed read is never taken for none. A Profile there already
 * (another phone's, or this save's whose answer never came back) is left
 * exactly as it is and the draft goes. With none, the confirmed answers and
 * their units go in one `PUT /v1/profile`, then the draft goes, onboarding
 * is done with on this phone and `Profile Filled` is sent. A failure stops
 * with the draft kept, for `retry` to run it all once more (a save whose
 * answer was lost then finds its Profile). Every step after an await checks
 * the User who started it is still signed in, and stops quietly when not,
 * so another User never gets these answers or this navigation. A draft that
 * doesn't make a whole Profile (`onboardingProfileOf`) is never saved: it's
 * the Workout tab, where today's onboarding asks.
 */
export const useSaveOnboardingAnswers = (userId: string | null | undefined) => {
  const queryClient = useQueryClient();
  const region = useLocales()[0]?.regionCode ?? null;
  const { mutateAsync: storeProfile } = useStoreProfileMutation();
  const [state, setState] = useState<SaveOnboardingAnswers>(WORKING);
  const running = useRef(false);
  const started = useRef<string | null>(null);

  const run = useCallback(async () => {
    if (!userId || running.current) {
      return;
    }

    running.current = true;
    setState(WORKING);

    const failed = await saveOnboardingAnswers({
      queryClient,
      region,
      storeProfile,
      userId,
    });

    running.current = false;

    if (failed) {
      setState(failed);
    }
  }, [queryClient, region, storeProfile, userId]);

  // Once per User the screen opens for; after that only `retry` runs it.
  useEffect(() => {
    if (userId && started.current !== userId) {
      started.current = userId;
      void run();
    }
  }, [run, userId]);

  const retry = useCallback(() => {
    void run();
  }, [run]);

  return { retry, state };
};
