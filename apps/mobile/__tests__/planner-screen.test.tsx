/**
 * The planner on the mounted-screen seam: the real screen, form, Profile read
 * and Public API client over the fake Public API, with the router recorded
 * and the native-backed primitives for stand-ins. The form opens on the
 * User's Training preferences (ADR 0034, FIT-1322) and saves nothing to the
 * Profile.
 */
import { existsSync } from "node:fs";
import path from "node:path";

import { goals } from "@fitme/core";
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";

import PlannerScreen from "~/app/planner";
import { useProfileQuery } from "~/hooks/queries/profiles";
import { useAppLanguageSync } from "~/lib/i18n";
import { getTabTitle } from "~/lib/tabs";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import {
  backend,
  FAKE_USER_ID,
  fakePublicApi,
} from "~/test-utils/fake-public-api";
import { createTestQueryClient, settle } from "~/test-utils/query-client";

jest.mock("expo-router", () => ({
  router: { back: jest.fn(), dismissTo: jest.fn() },
  Stack: {
    Screen: jest.requireActual<typeof import("~/test-utils/router-stub")>(
      "~/test-utils/router-stub"
    ).StackScreenStub,
  },
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));

jest.mock("react-native-keyboard-controller", () => ({
  KeyboardAwareScrollView:
    jest.requireActual<typeof import("react-native")>("react-native").View,
}));

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

// The SwiftUI slider can't mount under Jest: an adjustable View carrying its
// range, step and value, whose `valueChange` event is a slide.
jest.mock("~/components/ui/slider", () => {
  const { View: MockView } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return {
    Slider: ({
      max,
      min,
      onValueChange,
      step,
      testID,
      value,
    }: {
      max: number;
      min: number;
      onValueChange: (value: number) => void;
      step: number;
      testID: string;
      value: number;
    }) => (
      <MockView
        accessibilityHint={`step ${step}`}
        accessibilityRole="adjustable"
        accessibilityValue={{ max, min, now: value }}
        // @ts-expect-error -- fired by fireEvent(…, "valueChange", value)
        onValueChange={onValueChange}
        testID={testID}
      />
    ),
  };
});

const PROFILE_GET = "GET /v1/profile";
const SLIDER = "workout-duration-slider";

const SAVED = {
  experience_level: "advanced",
  frequency: 4,
  goal: "strength-performance",
  place: "home",
  workout_duration: 75,
} as const;

let queryClient = createTestQueryClient();

// The root layout's language sync, which follows the device's languages.
function Planner() {
  useAppLanguageSync();

  return <PlannerScreen />;
}

/** Opens the planner and lets the Profile read land. */
const mount = async ({ waitForProfile = true } = {}) => {
  queryClient = createTestQueryClient();
  await render(
    <QueryClientProvider client={queryClient}>
      <Planner />
    </QueryClientProvider>
  );

  if (waitForProfile) {
    await settle(queryClient);
  }
};

/** Another screen (Profile, Edit Profile) reads the Profile first. */
const readProfileBefore = async () => {
  queryClient = createTestQueryClient();
  await queryClient.fetchQuery(useProfileQuery.getFetchOptions());
};

/** Opens the planner over a client that may hold a Profile already. */
const openOn = async (client: typeof queryClient) => {
  await render(
    <QueryClientProvider client={client}>
      <Planner />
    </QueryClientProvider>
  );
};

const send = async (label = "Get my plan!") => {
  await fireEvent.press(screen.getByText(label));
  await settle(queryClient);
};

/** The request handed to the Arnold tab, one line per answer. */
const sentRequest = () => {
  expect(router.dismissTo).toHaveBeenCalledTimes(1);

  const [target] = jest.mocked(router.dismissTo).mock.calls[0] as [
    { params: { initialMessage: string }; pathname: string },
  ];

  return target;
};

describe("PlannerScreen", () => {
  beforeEach(() => {
    jest.mocked(router.back).mockClear();
    jest.mocked(router.dismissTo).mockClear();
    backend.reset();
  });

  it("hands the plan request off to the Arnold tab", async () => {
    await mount();

    await fireEvent.press(screen.getByText("Gain muscle"));
    await fireEvent.press(screen.getByTestId("experience-beginner"));
    await fireEvent.press(screen.getByTestId("frequency-3"));
    await send();

    const target = sentRequest();

    expect(target.pathname).toBe("/(tabs)/arnold");
    expect(target.params.initialMessage).toContain("- Frequency: 3 days");

    // The pathname is the Arnold tab: its route and its tab bar title.
    const tab = target.pathname.split("/").at(-1) ?? "";
    expect(getTabTitle(tab)).toBe("Arnold AI");
    expect(
      // Jest runs from apps/mobile.
      existsSync(path.resolve(`app/(tabs)/${tab}/index.tsx`))
    ).toBe(true);
  });

  it("hands the request over once however often the button is tapped", async () => {
    backend.seedProfile(FAKE_USER_ID, SAVED);
    await mount();
    await fireEvent.press(screen.getByText("Get my plan!"));
    await send();

    // `sentRequest` checks there was exactly one.
    expect(sentRequest().params.initialMessage).toContain(
      "- Frequency: 4 days"
    );
  });

  it.each([
    ["en-US", "Cancel"],
    ["uk-UA", "Скасувати"],
  ])(
    "closes on Cancel and sends Arnold nothing, in %s",
    async (deviceLanguage, cancel) => {
      setDeviceLanguages([deviceLanguage]);
      // Complete, so only Cancel keeps the request from going out.
      backend.seedProfile(FAKE_USER_ID, SAVED);
      await mount();

      await fireEvent.press(screen.getByRole("button", { name: cancel }));
      await settle(queryClient);

      expect(router.back).toHaveBeenCalledTimes(1);
      expect(router.dismissTo).not.toHaveBeenCalled();
    }
  );

  it("plans home workouts", async () => {
    await mount();

    expect(screen.queryByText("Soon")).toBeNull();

    await fireEvent.press(screen.getByText("Gain muscle"));
    await fireEvent.press(screen.getByTestId("experience-beginner"));
    await fireEvent.press(screen.getByTestId("place-home"));
    await fireEvent.press(screen.getByTestId("frequency-3"));
    await send();

    expect(sentRequest().params.initialMessage).toContain("- Place: Home");
  });

  it("opens complete with every Training preference saved and sends it at once", async () => {
    backend.seedProfile(FAKE_USER_ID, SAVED);
    await mount();

    expect(screen.getByTestId("goal-strength-performance")).toBeChecked();
    expect(screen.getByText("75 minutes")).toBeTruthy();
    expect(screen.getByTestId(SLIDER)).toHaveAccessibilityValue({ now: 75 });

    await send();

    expect(sentRequest().params.initialMessage).toBe(
      [
        "Please create a workout plan for me with the following details:",
        "- Goal: Strength & Performance",
        "- Experience: Advanced",
        "- Workout duration: 75 minutes",
        "- Place: Home",
        "- Frequency: 4 days per week",
      ].join("\n")
    );
  });

  it("starts the rest as today when only some are saved", async () => {
    backend.seedProfile(FAKE_USER_ID, { goal: "recomposition", place: "home" });
    await mount();

    expect(screen.getByTestId("goal-recomposition")).toBeChecked();
    expect(screen.getByText("60 minutes")).toBeTruthy();

    await send();

    // Experience and frequency have no answer.
    await expect(screen.findAllByText("Required")).resolves.toHaveLength(2);
    expect(router.dismissTo).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId("experience-beginner"));
    await fireEvent.press(screen.getByTestId("frequency-2"));
    await send();

    const request = sentRequest().params.initialMessage;
    expect(request).toContain("- Goal: Recomposition");
    expect(request).toContain("- Place: Home");
    expect(request).toContain("- Workout duration: 60 minutes");
  });

  it.each([
    [
      "with no Training preference saved",
      () => backend.seedProfile(FAKE_USER_ID),
    ],
    ["without a Profile", () => undefined],
    [
      "when the Profile can't be read",
      () => {
        backend.seedProfile(FAKE_USER_ID, SAVED);
        fakePublicApi.failNext(PROFILE_GET, { status: 500 });
      },
    ],
  ])("opens as today %s", async (_case, arrange) => {
    arrange();
    await mount();

    expect(screen.getByText("60 minutes")).toBeTruthy();
    expect(screen.getByTestId("place-gym")).toHaveTextContent("Gym");

    await send();

    // Goal, experience and frequency have no default.
    await expect(screen.findAllByText("Required")).resolves.toHaveLength(3);
    expect(router.dismissTo).not.toHaveBeenCalled();
  });

  it("fills in a late Profile without overwriting what the User changed", async () => {
    backend.seedProfile(FAKE_USER_ID, SAVED);
    const release = fakePublicApi.pause(PROFILE_GET);
    await mount({ waitForProfile: false });

    // The form is there before the Profile.
    await fireEvent.press(screen.getByTestId("goal-fat-loss"));
    // Gym is where the form starts: picked, it's still the User's.
    await fireEvent.press(screen.getByTestId("place-gym"));

    await act(async () => {
      release();
      await settle(queryClient);
    });

    expect(screen.getByTestId("goal-fat-loss")).toBeChecked();
    expect(screen.getByText("75 minutes")).toBeTruthy();

    await send();

    const request = sentRequest().params.initialMessage;
    expect(request).toContain("- Goal: Lose Weight");
    expect(request).toContain("- Place: Gym");
    expect(request).toContain("- Experience: Advanced");
    expect(request).toContain("- Frequency: 4 days per week");
    expect(request).toContain("- Workout duration: 75 minutes");
  });

  it("opens on a Profile already read, before any new read lands", async () => {
    backend.seedProfile(FAKE_USER_ID, SAVED);
    await readProfileBefore();
    const release = fakePublicApi.pause(PROFILE_GET);
    await openOn(queryClient);

    expect(screen.getByTestId("goal-strength-performance")).toBeChecked();
    expect(screen.getByText("75 minutes")).toBeTruthy();

    await act(async () => {
      release();
      await settle(queryClient);
    });

    expect(screen.getByTestId("goal-strength-performance")).toBeChecked();
  });

  it("takes the answers changed since the Profile was read", async () => {
    backend.seedProfile(FAKE_USER_ID, SAVED);
    await readProfileBefore();
    // Arnold saves new ones meanwhile.
    backend.reset();
    backend.seedProfile(FAKE_USER_ID, {
      ...SAVED,
      goal: "fat-loss",
      place: "gym",
    });
    const release = fakePublicApi.pause(PROFILE_GET);
    await openOn(queryClient);

    // The one read: the User changes the length before the refresh lands.
    expect(screen.getByTestId("goal-strength-performance")).toBeChecked();
    await fireEvent(screen.getByTestId(SLIDER), "valueChange", 30);

    await act(async () => {
      release();
      await settle(queryClient);
    });

    expect(screen.getByTestId("goal-fat-loss")).toBeChecked();

    await fireEvent.press(screen.getByText("Get my plan!"));
    await settle(queryClient);

    const request = sentRequest().params.initialMessage;
    expect(request).toContain("- Goal: Lose Weight");
    expect(request).toContain("- Place: Gym");
    expect(request).toContain("- Workout duration: 30 minutes");
  });

  it("moves the length in steps of 15 minutes and takes a saved one to the nearest", async () => {
    backend.seedProfile(FAKE_USER_ID, { workout_duration: 50 });
    await mount();

    const slider = screen.getByTestId(SLIDER);
    expect(slider).toHaveAccessibilityValue({ max: 120, min: 30, now: 45 });
    expect(slider).toHaveProp("accessibilityHint", "step 15");
    expect(screen.getByText("45 minutes")).toBeTruthy();

    await fireEvent(slider, "valueChange", 105);

    expect(screen.getByText("105 minutes")).toBeTruthy();
  });

  it.each(goals.map((goal) => [goal]))(
    "offers the goal %s and asks Arnold for it",
    async (goal) => {
      await mount();

      await fireEvent.press(screen.getByTestId(`goal-${goal}`));
      await fireEvent.press(screen.getByTestId("experience-beginner"));
      await fireEvent.press(screen.getByTestId("frequency-3"));
      await send();

      const label = {
        "fat-loss": "Lose Weight",
        "general-health-fitness": "General Health & Fitness",
        "muscle-gain": "Gain Muscle",
        recomposition: "Recomposition",
        "strength-performance": "Strength & Performance",
      }[goal];

      expect(sentRequest().params.initialMessage).toContain(`- Goal: ${label}`);
    }
  );

  it("saves nothing to the Profile", async () => {
    backend.seedProfile(FAKE_USER_ID, SAVED);
    await mount();

    await fireEvent.press(screen.getByTestId("goal-muscle-gain"));
    await fireEvent.press(screen.getByTestId("experience-beginner"));
    await send();

    sentRequest();
    // The one read: no write of any kind.
    expect(fakePublicApi.requests.map(({ route }) => route)).toEqual([
      PROFILE_GET,
    ]);
  });

  it("walks every step in Ukrainian on a Ukrainian device", async () => {
    setDeviceLanguages(["uk-UA"]);
    await mount();

    // Goal
    expect(screen.getByText("Ціль")).toBeTruthy();
    expect(screen.getByText("Яка ваша ціль?")).toBeTruthy();

    for (const goal of [
      "Скинути вагу",
      "Набрати м’язи",
      "Скинути жир і набрати м’язи",
      "Розвинути силу",
      "Тримати форму",
    ]) {
      expect(screen.getByText(goal)).toBeTruthy();
    }

    // Experience
    expect(screen.getByText("Досвід")).toBeTruthy();
    expect(screen.getByText("Який у вас досвід тренувань?")).toBeTruthy();

    for (const [level, description] of [
      ["Початківець", "0–6 міс. досвіду"],
      ["Середній рівень", "6 міс. – 3 роки досвіду"],
      ["Досвідчений", "3+ роки досвіду"],
    ]) {
      expect(screen.getByText(level)).toBeTruthy();
      expect(screen.getByText(description)).toBeTruthy();
    }

    // Workout duration, its default in Ukrainian's "many" form
    expect(screen.getByText("Тривалість тренування")).toBeTruthy();
    expect(screen.getByText("60 хвилин")).toBeTruthy();

    // Place
    expect(screen.getByText("Місце")).toBeTruthy();
    expect(screen.getByText("Спортзал")).toBeTruthy();
    expect(screen.getByText("Вдома")).toBeTruthy();
    expect(screen.queryByText("Скоро")).toBeNull();

    // Frequency
    expect(screen.getByText("Частота")).toBeTruthy();
    expect(
      screen.getByText("Скільки разів на тиждень ви хочете тренуватися?")
    ).toBeTruthy();

    // Custom note
    expect(screen.getByText("Власна примітка")).toBeTruthy();
    expect(
      screen.getByPlaceholderText("Напр.: хочу приділяти більше уваги пресу")
    ).toBeTruthy();

    expect(screen.queryByText("Goal")).toBeNull();
    expect(screen.queryByText("Gain muscle")).toBeNull();
  });

  it("shows its own errors in Ukrainian", async () => {
    setDeviceLanguages(["uk-UA"]);
    await mount();

    await send("Отримати мій план!");

    // Goal, experience and frequency have no default.
    await expect(screen.findAllByText("Обов’язково")).resolves.toHaveLength(3);
    expect(screen.queryByText("Required")).toBeNull();
    expect(router.dismissTo).not.toHaveBeenCalled();
  });

  it("opens on the saved answers and asks Arnold in Ukrainian", async () => {
    setDeviceLanguages(["uk-UA"]);
    backend.seedProfile(FAKE_USER_ID, SAVED);
    await mount();

    expect(screen.getByText("75 хвилин")).toBeTruthy();

    await fireEvent.changeText(
      screen.getByPlaceholderText("Напр.: хочу приділяти більше уваги пресу"),
      "Більше пресу"
    );
    await send("Отримати мій план!");

    expect(sentRequest().params.initialMessage).toBe(
      [
        "Будь ласка, створи для мене план тренувань із такими параметрами:",
        "- Ціль: Сила та результативність",
        "- Досвід: Досвідчений",
        "- Тривалість тренування: 75 хвилин",
        "- Місце: Вдома",
        "- Частота: 4 дні на тиждень",
        "- Додаткові примітки: Більше пресу",
      ].join("\n")
    );
  });

  it("asks Arnold in Ukrainian on a Ukrainian device", async () => {
    setDeviceLanguages(["uk-UA"]);
    await mount();

    await fireEvent.press(screen.getByText("Набрати м’язи"));
    await fireEvent.press(screen.getByTestId("experience-beginner"));
    await fireEvent.press(screen.getByTestId("frequency-3"));
    await fireEvent.changeText(
      screen.getByPlaceholderText("Напр.: хочу приділяти більше уваги пресу"),
      "Більше пресу"
    );
    await send("Отримати мій план!");

    expect(sentRequest().params.initialMessage).toBe(
      [
        "Будь ласка, створи для мене план тренувань із такими параметрами:",
        "- Ціль: Набір м’язової маси",
        "- Досвід: Початківець",
        "- Тривалість тренування: 60 хвилин",
        "- Місце: Спортзал",
        "- Частота: 3 дні на тиждень",
        "- Додаткові примітки: Більше пресу",
      ].join("\n")
    );
  });
});
