/**
 * Runs in every test file after the framework is installed
 * (`setupFilesAfterEnv` in jest.config.js).
 */
import { afterEach, beforeAll, jest } from "@jest/globals";

import { clearAddedSets } from "~/hooks/added-sets";
import { resetArnoldRequests } from "~/hooks/arnold-request";
import { resetEquipmentChoices } from "~/hooks/equipment-choice";
import { resetMuscleChoices } from "~/hooks/muscle-choice";
import { closeOpenSetNote } from "~/hooks/open-set-note";
import { resetPlanDrafts } from "~/hooks/plan-draft";
import { forgetProfileChanges } from "~/hooks/profile-change-queue";
import { resetAnalyticsIdentity } from "~/lib/analytics";
import { overrideAnalyticsDecision } from "~/lib/analytics-decision";
import { overrideNewOnboarding } from "~/lib/new-onboarding";
import { forgetOpenedOnboarding } from "~/lib/onboarding";
import { forgetOnboardingDraft } from "~/lib/onboarding-draft";
import { forgetOnboardingWayOut } from "~/lib/onboarding-way-out";
import { resetDeviceLanguages } from "~/test-utils/device-locales";
import {
  resetSentAnalytics,
  TEST_POSTHOG_KEY,
} from "~/test-utils/fake-analytics";
import { fakeArnold } from "~/test-utils/fake-arnold";
import { fakeClerk } from "~/test-utils/fake-clerk";
import { fakeCreatorCodes } from "~/test-utils/fake-creator-codes";
import { fakePublicApi } from "~/test-utils/fake-public-api";
import { fakeRevenueCat } from "~/test-utils/fake-revenuecat";
import { fakeSignUp } from "~/test-utils/fake-sign-up";
import { resetHaptics } from "~/test-utils/haptics-stub";
import { clearTestQueryClients } from "~/test-utils/query-client";
import { resetSignedInUser } from "~/test-utils/signed-in-user";
import { resetToasts } from "~/test-utils/toast-stub";

// Drops each test's queries and mutations, with any timer they hold. Runs
// after @testing-library/react-native's own cleanup (registered when
// query-client.ts imports it, so first), once the screen is unmounted.
afterEach(() => {
  clearTestQueryClients();
});

// A request to a route the fake Public API doesn't implement fails the test
// that sent it, whatever the screen did with the 501.
afterEach(() => {
  const { unhandled } = fakePublicApi;
  fakePublicApi.reset();

  if (unhandled.length > 0) {
    throw new Error(
      `Fake Public API has no route for: ${unhandled.join(", ")}. Add it to test-utils/fake-public-api.ts.`
    );
  }
});

// The real `fetch` goes back in place for the next test, whether or not this
// one stood the fake Arnold in for it, and a request to a route the fake
// doesn't answer fails the test that sent it.
afterEach(() => {
  const { unhandled } = fakeArnold;
  fakeArnold.reset();

  if (unhandled.length > 0) {
    throw new Error(
      `Fake Arnold has no route for: ${unhandled.join(", ")}. Add it to test-utils/fake-arnold.ts.`
    );
  }
});

// Nothing one test handed Arnold waits for the next: it lives in memory,
// outliving the screen.
afterEach(() => {
  resetArnoldRequests();
});

// Every test starts on an English device, whatever the last one set.
afterEach(() => {
  resetDeviceLanguages();
});

// Every test starts with no Muscle group chosen, as the app does: the Library
// tab's choice lives in memory, outliving its screen.
afterEach(() => {
  resetMuscleChoices();
  resetEquipmentChoices();
});

// Every test starts with no Plan editor draft, as the app does: a draft
// lives in memory, outliving the editor that made it.
afterEach(() => {
  resetPlanDrafts();
});

// Every test starts with no set added to a Workout, as the app does:
// an added set lives in memory until it's logged, outliving its screen.
afterEach(() => {
  clearAddedSets();
});

// Every test starts with no Profile change waiting to be saved, as the app
// does: the onboarding summary's live in memory, outliving its screen.
afterEach(() => {
  forgetProfileChanges();
});

// Every test starts with onboarding not opened for anyone, as a launch does.
afterEach(() => {
  forgetOpenedOnboarding();
  forgetOnboardingWayOut();
});

// Every test starts with no onboarding draft, as a fresh install does: it's
// kept in MMKV, which outlives a test.
afterEach(() => {
  forgetOnboardingDraft();
});

// Every test starts with no set's note open: which one is lives in memory,
// outliving its row.
afterEach(() => {
  closeOpenSetNote();
});

// Every test starts with a free RevenueCat customer, no restore counted or
// failing and no customer info listener left from the last one.
afterEach(() => {
  fakeRevenueCat.reset();
});

// Every test starts with the fake Clerk User as configured by default: its
// name, email addresses, providers and password, no call recorded, no
// failure queued and a fresh session. Before the signed-in User is reset,
// which signs that User back in.
afterEach(() => {
  fakeClerk.reset();
  fakeSignUp.reset();
});

// Every test starts with no Creator served and no User holding a Creator
// code, on the fake Public API's side and Clerk's.
afterEach(() => {
  fakeCreatorCodes.reset();
});

// Every test starts with the fake Public API's User signed in, whoever the
// last one signed in (`signInAs`).
afterEach(() => {
  resetSignedInUser();
});

// Every test starts with no toast on screen: the stand-in keeps each one
// until now, where the real one hides it after a few seconds.
afterEach(() => {
  resetToasts();
});

// The first test of a file starts with nothing recorded either: importing the
// wrapper builds its client before any test runs.
beforeAll(() => {
  resetSentAnalytics();
});

// Every test starts with nothing sent to analytics, and with the wrapper
// sending under the test key, whatever the last one switched
// (`overrideAnalyticsDecision`, `EXPO_PUBLIC_POSTHOG_KEY`).
afterEach(() => {
  resetSentAnalytics();
  // Nobody identified on the device, as on a fresh install.
  resetAnalyticsIdentity();
  process.env.EXPO_PUBLIC_POSTHOG_KEY = TEST_POSTHOG_KEY;
  overrideAnalyticsDecision(true);
});

// Every test starts with the new onboarding off, whatever the last one
// switched (`overrideNewOnboarding`).
afterEach(() => {
  overrideNewOnboarding(false);
});

// Every test starts with no haptic recorded.
afterEach(() => {
  resetHaptics();
});

// Every test starts with no mock call recorded, implementations kept. A mock
// holds each call's arguments, so one a screen calls as it renders (the Arnold
// screen's `useKeyboardHandler`) would keep every test's tree in memory until
// the file ends (FIT-1278).
afterEach(() => {
  jest.clearAllMocks();
});
