/**
 * The onboarding Profile screen on the mounted-screen seam: the real screen,
 * form, hooks and Public API client, with the client's `fetch` swapped for the
 * fake Public API (`test-utils/`), Clerk for a signed-in User, and the
 * SwiftUI-backed primitives for stand-ins.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import * as Sentry from "@sentry/react-native";
import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import { useCallback } from "react";
import { Pressable, Text } from "react-native";

import ProfileScreen from "~/app/onboarding/profile";
import { useAppLanguageSync } from "~/lib/i18n";
import { NO_TRAINING_PREFERENCES } from "~/lib/training-preferences";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { sentAnalytics } from "~/test-utils/fake-analytics";
import {
  backend,
  FAKE_SESSION_TOKEN,
  FAKE_USER_ID,
  fakePublicApi,
} from "~/test-utils/fake-public-api";
import { fakeRevenueCat } from "~/test-utils/fake-revenuecat";
import {
  createTestQueryClient,
  settle,
  until,
} from "~/test-utils/query-client";

jest.mock("expo-router", () => ({
  router: { dismissTo: jest.fn(), push: jest.fn() },
  Stack: { Screen: () => null },
}));

jest.mock("@sentry/react-native", () => ({ captureException: jest.fn() }));

// A free customer who has never paid, so a saved Profile goes on to the
// promo code step (`onboarding-promo-code.test.tsx` covers who skips it).
jest.mock(
  "react-native-purchases",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-revenuecat")>(
      "~/test-utils/fake-revenuecat"
    ).purchasesModule
);

/** The signed-in User's public metadata, which a test can give a Creator code. */
let mockPublicMetadata: { creatorCode?: { code: string; name: string } } = {};

jest.mock("@clerk/expo", () => ({
  useUser: () => ({
    isLoaded: true,
    user: { id: "user_test", publicMetadata: mockPublicMetadata },
  }),
}));

jest.mock("~/lib/clerk", () => ({
  // RevenueCat's customer reads are the signed-in User's.
  getClerk: () => ({
    user: {
      id: jest.requireActual<typeof import("~/test-utils/fake-public-api")>(
        "~/test-utils/fake-public-api"
      ).FAKE_USER_ID,
    },
  }),
  getCurrentUserId: () =>
    jest.requireActual<typeof import("~/test-utils/fake-public-api")>(
      "~/test-utils/fake-public-api"
    ).FAKE_USER_ID,
}));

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

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

// One option of the wheel stand-in. Top-level (and `mock`-prefixed, so the
// factory may use it) because the React Compiler rewrites components declared
// inside a `jest.mock` factory into code the factory can't reach.
const MockWheelOption = ({
  onValueChange,
  value,
}: {
  onValueChange: (value: number) => void;
  value: number;
}) => {
  const handlePress = useCallback(
    () => onValueChange(value),
    [onValueChange, value]
  );

  return (
    <Pressable onPress={handlePress} testID={`wheel-${value}`}>
      <Text>{value}</Text>
    </Pressable>
  );
};

// The SwiftUI wheel can't mount under Jest. Like the native one, the stand-in
// reports a value only when one of its options is tapped.
jest.mock("~/components/ui/picker", () => {
  const { View: MockView } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return {
    Picker: ({
      onValueChange,
      options,
    }: {
      onValueChange: (value: number) => void;
      options: { value: number }[];
    }) => (
      <MockView>
        {options.map((option) => (
          <MockWheelOption
            key={option.value}
            onValueChange={onValueChange}
            value={option.value}
          />
        ))}
      </MockView>
    ),
  };
});

const PROFILE_GET = "GET /v1/profile";
const PROFILE_PATCH = "PATCH /v1/profile";
const PROFILE_PUT = "PUT /v1/profile";

const LOAD_ERROR =
  "Couldn't load your profile. Please check your connection and try again.";

/** Every request but the Profile's reads. */
const writes = () =>
  fakePublicApi.requests.filter(({ route }) => route !== PROFILE_GET);

const SAVE_ERROR =
  "Couldn't save your profile. Please check your connection and try again.";

let queryClient = createTestQueryClient();

/** The screen under the root layout's language sync. */
function App() {
  useAppLanguageSync();

  return <ProfileScreen />;
}

const mount = async () => {
  queryClient = createTestQueryClient();
  await render(
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  );
  await settle(queryClient);
};

/** Opens a row's wheel and taps `value` on it. */
const pick = async (row: string, value: number) => {
  await fireEvent.press(screen.getByText(row));
  await fireEvent.press(screen.getByTestId(`wheel-${value}`));
};

const fillAndSubmit = async () => {
  await fireEvent.press(screen.getByLabelText("Male"));
  await pick("Age", 28);
  await pick("Weight", 80);
  await pick("Height", 182);
  await fireEvent.press(screen.getByText("Next"));
  await settle(queryClient);
};

describe("onboarding ProfileScreen", () => {
  beforeEach(() => {
    // A metric device, so the form suggests centimeters and kilograms.
    setDeviceLanguages(["en-GB"]);
    jest.clearAllMocks();
    backend.reset();
    mockPublicMetadata = {};
  });

  it("starts from an empty form without a Profile", async () => {
    await mount();

    // `GET /v1/profile` answered `{ data: null }`.
    expect(fakePublicApi.count(PROFILE_GET)).toBe(1);
    expect(screen.getAllByText("Not Set")).toHaveLength(3);
    expect(screen.getByLabelText("Male")).not.toBeChecked();
    expect(screen.getByLabelText("Female")).not.toBeChecked();
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
  });

  it("starts from the saved Profile when onboarding runs again", async () => {
    backend.seedProfile(FAKE_USER_ID, {
      age: 40,
      gender: "female",
      height: 165,
      weight: 58.5,
    });
    await mount();

    for (const text of ["40 y.o.", "58.5 kg", "165 cm"]) {
      expect(screen.getByText(text)).toBeTruthy();
    }

    expect(screen.getByLabelText("Female")).toBeChecked();
  });

  it("shows its error state instead of the form when the Profile can't be read", async () => {
    backend.seedProfile(FAKE_USER_ID, { age: 40 });
    fakePublicApi.failNext(PROFILE_GET, { status: 503 });
    await mount();

    // Without knowing whether a Profile is saved, no form to replace it.
    expect(screen.getByText(LOAD_ERROR)).toBeTruthy();
    expect(screen.queryByText("Next")).toBeNull();

    await fireEvent.press(screen.getByText("Try Again"));
    await settle(queryClient);

    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
    expect(screen.getByText("40 y.o.")).toBeTruthy();
    expect(screen.getByText("Next")).toBeTruthy();
  });

  it("says how long to wait when reading the Profile was rate limited", async () => {
    fakePublicApi.failNext(PROFILE_GET, { retryAfterSeconds: 42, status: 429 });
    await mount();

    expect(
      screen.getByText("Too many requests: please try again in 42 s.")
    ).toBeTruthy();
    expect(screen.getByText("Try Again")).toBeTruthy();
    expect(screen.queryByText("Next")).toBeNull();
  });

  it("keeps the cached Profile when reading it again fails", async () => {
    backend.seedProfile(FAKE_USER_ID, { age: 40 });
    await mount();
    fakePublicApi.failNext(PROFILE_GET, "network");

    await queryClient.refetchQueries({ queryKey: ["profile"] });
    await settle(queryClient);

    expect(fakePublicApi.count(PROFILE_GET)).toBe(2);
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
    expect(screen.getByText("40 y.o.")).toBeTruthy();
    expect(screen.getByText("Next")).toBeTruthy();
  });

  it("moves on only once the Profile is saved", async () => {
    await mount();
    const resume = fakePublicApi.pause(PROFILE_PUT);

    await fireEvent.press(screen.getByLabelText("Male"));
    await pick("Age", 28);
    await pick("Weight", 80);
    await pick("Height", 182);
    await fireEvent.press(screen.getByText("Next"));
    await until(() => fakePublicApi.count(PROFILE_PUT) === 1);

    expect(router.push).not.toHaveBeenCalled();

    resume();
    await settle(queryClient);
    expect(router.push).toHaveBeenCalledWith("/onboarding/promo-code");
  });

  it("creates the Profile through the Public API, then moves on to the promo code step", async () => {
    await mount();

    await fillAndSubmit();

    expect(writes()).toEqual([
      {
        authorization: `Bearer ${FAKE_SESSION_TOKEN}`,
        body: {
          age: 28,
          gender: "male",
          height: 182,
          measurement_system: "metric",
          weight: 80,
        },
        path: "/v1/profile",
        query: {},
        route: PROFILE_PUT,
      },
    ]);
    expect(backend.profile(FAKE_USER_ID)).toEqual({
      ...NO_TRAINING_PREFERENCES,
      age: 28,
      gender: "male",
      height: 182,
      measurement_system: "metric",
      user_id: FAKE_USER_ID,
      weight: 80,
    });
    // The answer shows as the Profile, so Edit Profile starts from the saved
    // one, with no second read.
    expect(fakePublicApi.count(PROFILE_GET)).toBe(1);
    expect(queryClient.getQueryData(["profile"])).toEqual({
      ...NO_TRAINING_PREFERENCES,
      age: 28,
      gender: "male",
      height: 182,
      measurement_system: "metric",
      units: { height: "cm", weight: "kg" },
      weight: 80,
    });
    expect(sentAnalytics.events()).toContainEqual({
      name: "Profile Filled",
      properties: {
        age: 28,
        gender: "male",
        weight_unit: "metric",
      },
    });
    expect(router.push).toHaveBeenCalledWith("/onboarding/promo-code");
  });

  describe("who is asked for a promo code", () => {
    it("goes straight on to Create Plan for a User who already has a code", async () => {
      mockPublicMetadata = { creatorCode: { code: "TESTMIKE", name: "Mike" } };
      await mount();

      await fillAndSubmit();

      expect(router.push).not.toHaveBeenCalled();
      expect(router.dismissTo).toHaveBeenCalledWith("/plans/create");
    });

    it("goes straight on to Create Plan for a User who has paid before", async () => {
      fakeRevenueCat.setLapsed();
      await mount();

      await fillAndSubmit();

      expect(router.push).not.toHaveBeenCalled();
      expect(router.dismissTo).toHaveBeenCalledWith("/plans/create");
    });

    it("asks a User in a free trial, who hasn't paid yet", async () => {
      fakeRevenueCat.setPro("trial");
      await mount();

      await fillAndSubmit();

      expect(router.push).toHaveBeenCalledWith("/onboarding/promo-code");
    });

    it("asks when RevenueCat can't say whether the User has paid", async () => {
      fakeRevenueCat.failReads();
      await mount();

      await fillAndSubmit();

      expect(router.push).toHaveBeenCalledWith("/onboarding/promo-code");
    });
  });

  it("sends only the changed fields when onboarding runs again, never making a second Profile", async () => {
    backend.seedProfile(FAKE_USER_ID, {
      age: 40,
      gender: "female",
      height: 182,
      weight: 60,
    });
    await mount();

    await fillAndSubmit();

    expect(writes()).toEqual([
      {
        authorization: `Bearer ${FAKE_SESSION_TOKEN}`,
        body: { age: 28, gender: "male", weight: 80 },
        path: "/v1/profile",
        query: {},
        route: PROFILE_PATCH,
      },
    ]);
    expect(backend.profiles).toEqual([
      {
        ...NO_TRAINING_PREFERENCES,
        age: 28,
        gender: "male",
        height: 182,
        measurement_system: "metric",
        user_id: FAKE_USER_ID,
        weight: 80,
      },
    ]);
    expect(router.push).toHaveBeenCalledWith("/onboarding/promo-code");
  });

  it("lets a value saved before today's bounds through a re-run", async () => {
    backend.seedProfile(FAKE_USER_ID, { age: 4, gender: "female" });
    await mount();

    await fireEvent.press(screen.getByLabelText("Male"));
    await fireEvent.press(screen.getByText("Next"));
    await settle(queryClient);

    expect(writes().map(({ body }) => body)).toEqual([{ gender: "male" }]);
    expect(backend.profile(FAKE_USER_ID)).toMatchObject({
      age: 4,
      gender: "male",
    });
    expect(router.push).toHaveBeenCalledWith("/onboarding/promo-code");
  });

  it("says how long to wait when there were too many requests", async () => {
    await mount();
    fakePublicApi.failNext(PROFILE_PUT, {
      retryAfterSeconds: 42,
      status: 429,
    });

    await fillAndSubmit();

    expect(
      screen.getByText(
        "Couldn't save your profile. Too many requests: please try again in 42 s."
      )
    ).toBeTruthy();
    expect(Sentry.captureException).not.toHaveBeenCalled();
    expect(backend.profile(FAKE_USER_ID)).toBeUndefined();
    expect(router.push).not.toHaveBeenCalled();
  });

  it.each([
    ["a 5xx", { status: 503 }],
    ["a network failure", "network"],
  ] as const)(
    "shows the error state on %s, writing nothing",
    async (_name, failure) => {
      await mount();
      fakePublicApi.failNext(PROFILE_PUT, failure);

      await fillAndSubmit();

      expect(screen.getByText(SAVE_ERROR)).toBeTruthy();
      expect(Sentry.captureException).toHaveBeenCalledTimes(1);
      expect(backend.profile(FAKE_USER_ID)).toBeUndefined();
      expect(sentAnalytics.events()).toEqual([]);
      expect(router.push).not.toHaveBeenCalled();
    }
  );
});

describe("onboarding ProfileScreen in Ukrainian", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    backend.reset();
  });

  it("says in Ukrainian it couldn't load the Profile", async () => {
    setDeviceLanguages(["uk-UA"]);
    fakePublicApi.failNext(PROFILE_GET, { status: 503 });
    await mount();

    expect(
      screen.getByText(
        "Не вдалося завантажити профіль. Перевірте з’єднання й спробуйте ще раз."
      )
    ).toBeTruthy();
    expect(screen.getByText("Спробувати ще раз")).toBeTruthy();
  });

  it("shows the form, its choices and units in Ukrainian on a metric device", async () => {
    setDeviceLanguages(["uk-UA"]);
    await mount();

    expect(
      screen.getByText(
        "Ми використаємо ці дані, щоб підлаштувати Fitme під вас."
      )
    ).toBeTruthy();
    expect(screen.getByText("Стать")).toBeTruthy();
    expect(screen.getByLabelText("Чоловік")).toBeTruthy();
    expect(screen.getByLabelText("Жінка")).toBeTruthy();
    expect(screen.getByText("Особисті параметри")).toBeTruthy();
    expect(screen.getAllByText("Не вказано")).toHaveLength(3);
    expect(screen.queryByText("Gender")).toBeNull();

    await fireEvent.press(screen.getByText("Далі"));

    await expect(screen.findByText("Вкажіть стать")).resolves.toBeTruthy();
    expect(screen.getByText("Вкажіть вік")).toBeTruthy();

    await pick("Вік", 28);
    await pick("Вага", 80);
    await pick("Зріст", 182);

    expect(screen.getByText("28 років")).toBeTruthy();
    expect(screen.getByText("80 кг")).toBeTruthy();
    expect(screen.getByText("182 см")).toBeTruthy();
  });

  it("follows the device's measurement system, not the language", async () => {
    setDeviceLanguages(["uk-US"]);
    await mount();

    await pick("Вік", 21);
    await pick("Вага", 176);

    expect(screen.getByText("21 рік")).toBeTruthy();
    expect(screen.getByText("176 фунт")).toBeTruthy();
  });

  it("says how long to wait in Ukrainian when there were too many requests", async () => {
    setDeviceLanguages(["uk-UA"]);
    await mount();
    fakePublicApi.failNext(PROFILE_PUT, {
      retryAfterSeconds: 42,
      status: 429,
    });

    await fireEvent.press(screen.getByLabelText("Чоловік"));
    await pick("Вік", 28);
    await pick("Вага", 80);
    await pick("Зріст", 182);
    await fireEvent.press(screen.getByText("Далі"));
    await settle(queryClient);

    expect(
      screen.getByText(
        "Не вдалося зберегти профіль. Забагато запитів: спробуйте ще раз через 42 с."
      )
    ).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });
});
