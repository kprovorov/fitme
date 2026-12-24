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
import type { OnboardingProfile } from "~/lib/onboarding-profile";
import { trainingPreferencesOf } from "~/lib/training-preferences";

/**
 * Where the save stands: under way, or stopped on a failed read of the
 * Profile or a failed save, each with its error for the screen to say.
 */
export type SaveOnboardingAnswers =
  | { readonly status: "working" }
  | {
      readonly error: unknown;
      readonly status: "failed";
      readonly step: "read" | "save";
    };

const WORKING: SaveOnboardingAnswers = { status: "working" };

interface SaveRun {
  readonly queryClient: QueryClient;
  readonly region: string | null;
  /**
   * The Users this screen sent a save for: a Profile read after one is that
   * save's, whose answer was lost on the way back.
   */
  readonly sentFor: Set<string>;
  readonly storeProfile: (data: StoreProfileData) => Promise<Profile>;
  readonly userId: string;
}

/** The answers saved: the draft goes, onboarding is done with, and it's told. */
const finishSaved = (userId: string, answers: OnboardingProfile) => {
  markOnboardingSeen(userId);
  forgetOnboardingDraft();
  void analytics.send("Profile Filled", profileFilledProperties(answers));
  leaveForWorkoutTab();
};

/**
 * One run of the save, outside React: answers the failure to show, or none
 * when it went on to the Workout tab or stopped for another User.
 */
const saveOnboardingAnswers = async ({
  queryClient,
  region,
  sentFor,
  storeProfile,
  userId,
}: SaveRun): Promise<SaveOnboardingAnswers | null> => {
  const isStillTheirs = () => getClerk().user?.id === userId;

  // Signed out or switched meanwhile, a failure (the token gone) is nobody's
  // to see or report; a 429 is the User's to wait out, not a bug.
  const fail = (
    step: "read" | "save",
    error: unknown
  ): SaveOnboardingAnswers | null => {
    if (!isStillTheirs()) {
      return null;
    }

    if (rateLimitedFor(error) === null) {
      Sentry.captureException(error);
    }

    return { error, status: "failed", step };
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

  const answers = onboardingProfileOf(
    readOnboardingDraft(userId),
    deviceMeasurementSystem(region)
  );

  if (profile !== null) {
    // This screen's own save, whose answer was lost: it landed.
    if (answers !== null && sentFor.has(userId)) {
      finishSaved(userId, answers);

      return null;
    }

    // Another Profile, left exactly as it is, and the draft with it for
    // filling its empty answers later.
    markOnboardingSeen(userId);
    leaveForWorkoutTab();

    return null;
  }

  if (answers === null) {
    leaveForWorkoutTab();

    return null;
  }

  const { age, gender, height, measurementSystem, weight } = answers;
  sentFor.add(userId);

  try {
    await storeProfile({
      age,
      gender,
      height,
      measurementSystem,
      profile: null,
      training: trainingPreferencesOf(answers),
      weight,
    });
  } catch (error) {
    return fail("save", error);
  }

  if (!isStillTheirs()) {
    return null;
  }

  finishSaved(userId, answers);

  return null;
};

/**
 * Onboarding's answers saved to the new User's Profile once they have an
 * account (project "New onboarding", Answers before there is an account),
 * then on to the Workout tab. Whether there is a Profile is read first,
 * fresh: a failed read is never taken for none. A Profile there already
 * (another phone's) is left exactly as it is, draft and all. With none, the
 * confirmed answers and their units go in one `PUT /v1/profile`, then the
 * draft goes, onboarding is done with on this phone and `Profile Filled` is
 * sent. A failure stops with the draft kept, for `retry` to run it all once
 * more: a save whose answer was lost then finds its Profile and finishes.
 * Every step after an await checks the User who started it is still signed
 * in, and stops quietly when not, so another User never gets these answers
 * or this navigation; a User signed in meanwhile gets a run of their own. A
 * draft that doesn't make a whole Profile (`onboardingProfileOf`) is never
 * saved: it's the Workout tab, where today's onboarding asks.
 */
export const useSaveOnboardingAnswers = (userId: string | null | undefined) => {
  const queryClient = useQueryClient();
  const region = useLocales()[0]?.regionCode ?? null;
  const { mutateAsync: storeProfile } = useStoreProfileMutation();
  const [state, setState] = useState<SaveOnboardingAnswers>(WORKING);
  const running = useRef(false);
  // A state too, so a run ending lets the effect start the next User's.
  const [isRunning, setIsRunning] = useState(false);
  const started = useRef<string | null>(null);
  const sentFor = useRef(new Set<string>());

  const run = useCallback(
    async (forUser: string) => {
      if (running.current) {
        return;
      }

      running.current = true;
      setIsRunning(true);
      setState(WORKING);

      const failed = await saveOnboardingAnswers({
        queryClient,
        region,
        sentFor: sentFor.current,
        storeProfile,
        userId: forUser,
      });

      running.current = false;
      setIsRunning(false);

      if (failed) {
        setState(failed);
      }
    },
    [queryClient, region, storeProfile]
  );

  // Once per User the screen opens for, a User signed in while another's
  // ran included; after that only `retry` runs it.
  useEffect(() => {
    if (userId && started.current !== userId && !isRunning) {
      started.current = userId;
      void run(userId);
    }
  }, [isRunning, run, userId]);

  const retry = useCallback(() => {
    if (userId) {
      void run(userId);
    }
  }, [run, userId]);

  return { retry, state };
};
