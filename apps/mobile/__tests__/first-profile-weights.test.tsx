/**
 * A first Profile in US or UK units converts every weight logged without one
 * (kilograms) on the server, so every weight on screen is read again
 * (FIT-1409): today's onboarding or Edit Profile mounted with History and a
 * Routine screen on one query cache, over the fake Public API, which converts
 * its rows as the API does. The new onboarding's save is covered in
 * `onboarding-save-answers.test.tsx`.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";

import HistoryScreen from "~/app/(tabs)/history/index";
import EditProfileScreen from "~/app/edit-profile";
import OnboardingProfileScreen from "~/app/onboarding/profile";
import RoutineScreen from "~/app/plans/[planId]/routines/[routineId]/index";
import { publicApi } from "~/lib/public-api";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { fakeClerk } from "~/test-utils/fake-clerk";
import {
  backend,
  FAKE_USER_ID,
  fakePublicApi,
} from "~/test-utils/fake-public-api";
import {
  createTestQueryClient,
  settle,
  until,
} from "~/test-utils/query-client";
import { signInAs } from "~/test-utils/signed-in-user";

jest.mock("expo-router", () => {
  const stub = {
    back: jest.fn(),
    canGoBack: () => true,
    dismissTo: jest.fn(),
    navigate: jest.fn(),
    push: jest.fn(),
    replace: jest.fn(),
  };

  return {
    Link: ({ children }: { children: ReactNode }) => children,
    router: stub,
    Stack: { Screen: () => null },
    useLocalSearchParams: () => ({ planId: "plan-1", routineId: "routine-1" }),
    useRouter: () => stub,
  };
});

// LegendList lays its items out on measure, which Jest never does: render
// the header and every item in a plain view instead.
jest.mock("@legendapp/list/react-native", () => ({
  LegendList: <T,>({
    data,
    keyExtractor,
    ListHeaderComponent,
    renderItem,
  }: {
    data: T[];
    keyExtractor: (item: T) => string;
    ListHeaderComponent: ReactNode;
    renderItem: (info: { item: T }) => ReactNode;
  }) => {
    const { Fragment } = jest.requireActual<typeof import("react")>("react");

    return (
      <>
        {ListHeaderComponent}
        {data.map((item) => (
          <Fragment key={keyExtractor(item)}>{renderItem({ item })}</Fragment>
        ))}
      </>
    );
  },
}));

jest.mock("@sentry/react-native", () => ({ captureException: jest.fn() }));

jest.mock(
  "@clerk/expo",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-clerk")>(
      "~/test-utils/fake-clerk"
    ).clerkModule
);

jest.mock(
  "react-native-purchases",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-revenuecat")>(
      "~/test-utils/fake-revenuecat"
    ).purchasesModule
);

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));

// Reanimated's worklets need a native module; the drawer only needs a View.
jest.mock("react-native-reanimated", () => {
  const { View } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return {
    __esModule: true,
    default: { View },
    useAnimatedStyle: () => ({}),
    useSharedValue: (value: number) => ({ value }),
    withTiming: (value: number) => value,
  };
});

jest.mock("~/components/exercises/exercise-image", () => () => null);

jest.mock("~/components/symbol-image", () => ({ SymbolImage: () => null }));

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

jest.mock("~/components/ui/dropdown-menu", () =>
  jest.requireActual("~/test-utils/dropdown-menu-stub")
);

jest.mock("~/components/ui/picker", () =>
  jest.requireActual("~/test-utils/picker-stub")
);

const PROFILE_GET = "GET /v1/profile";
const PROFILE_PUT = "PUT /v1/profile";
const HISTORY_GET = "GET /v1/workouts";
const PLAN_GET = "GET /v1/plans/{id}";

const SAVE_ERROR =
  "Couldn't save your profile. Please check your connection and try again.";

const MINUTE_MS = 60_000;

/** Trained without a Profile: a finished 4 × 50 kg set and a planned 5 × 100 kg. */
const seedWeightsInKilograms = () => {
  backend.seedPlan({
    id: "plan-1",
    is_active: true,
    name: "Strength",
    routines: [
      {
        exercises: [
          {
            sets: [
              {
                reps_recommended: 5,
                rest_recommended: 180,
                weight_recommended: 100,
              },
            ],
            slug: "barbell-back-squat",
          },
        ],
        id: "routine-1",
        name: "Leg Day",
      },
    ],
  });

  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 2, 9, 0);
  backend.workouts.push({
    finished_at: new Date(start.getTime() + 30 * MINUTE_MS).toISOString(),
    id: "workout-1",
    plan_id: "plan-1",
    routine_id: "routine-1",
    routineName: "Leg Day",
    started_at: start.toISOString(),
  });
  backend.exercises.push({
    exercise_slug: "barbell-back-squat",
    id: "workout-1-e1",
    order: 1,
    workout_id: "workout-1",
  });
  backend.sets.push({
    id: "workout-1-e1-s1",
    logged_at: start.toISOString(),
    order: 1,
    reps_completed: 4,
    reps_recommended: 4,
    rest_recommended: null,
    weight_completed: 50,
    weight_recommended: 50,
    workout_exercise_id: "workout-1-e1",
  });
};

let queryClient = createTestQueryClient();

const mount = async (ProfileScreen: () => ReactNode) => {
  queryClient = createTestQueryClient();
  await render(
    <QueryClientProvider client={queryClient}>
      <ProfileScreen />
      <HistoryScreen />
      <RoutineScreen />
    </QueryClientProvider>
  );
  await settle(queryClient);
};

const expectWeights = (volume: string, planned: string) => {
  expect(screen.getByText(`30min · 1 set · ${volume}`)).toBeTruthy();
  expect(
    screen.getByLabelText(`Set 1: 5 reps at ${planned}, rest 180 seconds`)
  ).toBeTruthy();
};

const expectKilograms = () => expectWeights("200 kg", "100 kg");

// 50 kg is 110.23 lbs a set, so 440.92 lbs of volume; 100 kg is 220.46 lbs.
const expectPounds = () => expectWeights("441 lbs", "220.46 lbs");

/** How often History and the Plan have been read. */
const weighedReads = () => [
  fakePublicApi.count(HISTORY_GET, { status: "finished" }),
  fakePublicApi.count(PLAN_GET),
];

const SCREENS = [
  {
    name: "Edit Profile",
    openWheel: (field: string) =>
      fireEvent.press(screen.getByRole("button", { name: field })),
    ProfileScreen: EditProfileScreen,
    submit: () =>
      fireEvent.press(screen.getByTestId("edit-profile-save-button")),
  },
  {
    name: "onboarding",
    openWheel: (field: string) => fireEvent.press(screen.getByText(field)),
    ProfileScreen: OnboardingProfileScreen,
    submit: () => fireEvent.press(screen.getByText("Next")),
  },
];

beforeEach(() => {
  jest.clearAllMocks();
  backend.reset();
  fakeClerk.setUser({ firstName: "Tony", lastName: "Stark" });
  setDeviceLanguages(["en-US"]);
  seedWeightsInKilograms();
});

describe.each(SCREENS)(
  "a first Profile from $name",
  ({ openWheel, ProfileScreen, submit }) => {
    /** Answers everything: without a Profile, an opened wheel fills its answer. */
    const fillInAndSubmit = async () => {
      await fireEvent.press(screen.getByLabelText("Male"));
      await openWheel("Age");
      await openWheel("Weight");
      await openWheel("Height");
      await submit();
    };

    const save = async () => {
      await fillInAndSubmit();
      await settle(queryClient);
    };

    it("shows every weight in pounds, with no restart", async () => {
      await mount(ProfileScreen);
      expectKilograms();

      await save();

      expect(backend.profile(FAKE_USER_ID)?.measurement_system).toBe("us");
      expectPounds();
    });

    it("shows them in pounds when the save's answer was lost", async () => {
      await mount(ProfileScreen);
      fakePublicApi.failNext(PROFILE_PUT, "lost");

      await save();

      expect(screen.getByText(SAVE_ERROR)).toBeTruthy();
      expect(backend.profile(FAKE_USER_ID)?.measurement_system).toBe("us");
      expectPounds();
    });

    it("shows them in pounds once the Profile can be read after a lost answer", async () => {
      await mount(ProfileScreen);
      fakePublicApi.failNext(PROFILE_PUT, "lost");
      fakePublicApi.failNext(PROFILE_GET, "network");

      await save();
      expect(backend.profile(FAKE_USER_ID)?.measurement_system).toBe("us");
      expectKilograms();

      await act(() => queryClient.refetchQueries({ queryKey: ["profile"] }));
      await settle(queryClient);

      expectPounds();
    });

    it("shows them in pounds when the save lands after the Profile was read again", async () => {
      await mount(ProfileScreen);
      fakePublicApi.failNext(PROFILE_PUT, "network");

      // The connection dropped with the save still on its way: the read after
      // the failure finds no Profile yet.
      await save();
      expect(backend.profile(FAKE_USER_ID)).toBeUndefined();
      expectKilograms();

      await publicApi().PUT("/v1/profile", {
        body: {
          age: 25,
          gender: "male",
          height: 70,
          measurement_system: "us",
          weight: 176,
        },
      });
      await act(() => queryClient.refetchQueries({ queryKey: ["profile"] }));
      await settle(queryClient);

      expectPounds();
    });

    it("reads none of them again when nothing was saved, then once when it is", async () => {
      await mount(ProfileScreen);
      const [history = 0, plan = 0] = weighedReads();
      fakePublicApi.failNext(PROFILE_PUT, { status: 503 });

      await save();
      expect(weighedReads()).toEqual([history, plan]);

      await submit();
      await settle(queryClient);

      expect(weighedReads()).toEqual([history + 1, plan + 1]);
      expectPounds();
    });

    it("reads none of them again in metric", async () => {
      setDeviceLanguages(["en-IE"]);
      await mount(ProfileScreen);
      const reads = weighedReads();

      await save();

      expect(backend.profile(FAKE_USER_ID)?.measurement_system).toBe("metric");
      expect(weighedReads()).toEqual(reads);
    });

    it.each([
      ["came", "pass"],
      ["was lost", "lost"],
    ] as const)(
      "reads nothing when its User signed out before the answer %s",
      async (_name, outcome) => {
        await mount(ProfileScreen);
        fakePublicApi.failNext(PROFILE_PUT, outcome);
        const resume = fakePublicApi.pause(PROFILE_PUT);
        await fillInAndSubmit();
        await until(() => fakePublicApi.count(PROFILE_PUT) === 1);
        const reads = weighedReads();
        const profileReads = fakePublicApi.count(PROFILE_GET);

        await act(() => signInAs("user_next"));
        resume();
        await settle(queryClient);

        expect(backend.profile(FAKE_USER_ID)?.measurement_system).toBe("us");
        expect(weighedReads()).toEqual(reads);
        expect(fakePublicApi.count(PROFILE_GET)).toBe(profileReads);
      }
    );
  }
);

describe("Edit Profile", () => {
  const save = async () => {
    await fireEvent.press(screen.getByTestId("edit-profile-save-button"));
    await settle(queryClient);
  };

  it("shows every weight in pounds when only the new name was refused", async () => {
    await mount(EditProfileScreen);
    fakeClerk.failNext("update", "network");
    await fireEvent.press(screen.getByLabelText("Male"));
    await fireEvent.press(screen.getByRole("button", { name: "Age" }));
    await fireEvent.press(screen.getByRole("button", { name: "Weight" }));
    await fireEvent.press(screen.getByRole("button", { name: "Height" }));
    await fireEvent.changeText(
      screen.getByTestId("edit-profile-first-name-input"),
      "Pepper"
    );

    await save();

    expect(screen.getByText(SAVE_ERROR)).toBeTruthy();
    expect(backend.profile(FAKE_USER_ID)?.measurement_system).toBe("us");
    expectPounds();
  });

  it("reads none of them again after an edit of a saved Profile", async () => {
    backend.seedProfile(FAKE_USER_ID, {
      gender: "female",
      measurement_system: "us",
    });
    await mount(EditProfileScreen);
    const reads = weighedReads();

    await fireEvent.press(screen.getByLabelText("Male"));
    await save();

    expect(backend.profile(FAKE_USER_ID)?.gender).toBe("male");
    expect(weighedReads()).toEqual(reads);
  });
});
