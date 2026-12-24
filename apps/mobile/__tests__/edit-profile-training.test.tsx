/**
 * Edit Profile's Training section (ADR 0034, FIT-1318) on the real screen,
 * form, hooks and Public API client over the fake Public API: goal,
 * experience, days a week, workout duration and place, each a row opening a
 * menu with Not Set, saved with the one Save button, only what changed sent.
 */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { useCallback } from "react";
import { Pressable, Text } from "react-native";

import EditProfileScreen from "~/app/edit-profile";
import { ACTIVE_PLAN_QUERY_KEY } from "~/hooks/queries/plans";
import { WEEKLY_GOALS_QUERY_KEY } from "~/hooks/queries/weekly-goals";
import { i18n } from "~/lib/i18n";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { fakeClerk } from "~/test-utils/fake-clerk";
import {
  backend,
  FAKE_USER_ID,
  fakePublicApi,
} from "~/test-utils/fake-public-api";
import { InAppLanguage } from "~/test-utils/in-app-language";
import { createTestQueryClient, settle } from "~/test-utils/query-client";

jest.mock("expo-router", () => ({
  router: { back: jest.fn() },
  Stack: { Screen: () => null },
}));

jest.mock("@sentry/react-native", () => ({ captureException: jest.fn() }));

jest.mock(
  "@clerk/expo",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-clerk")>(
      "~/test-utils/fake-clerk"
    ).clerkModule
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

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

jest.mock("~/components/ui/dropdown-menu", () =>
  jest.requireActual("~/test-utils/dropdown-menu-stub")
);

// One option of the wheel stand-in, as in edit-profile-screen.test.tsx.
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
const SAVE = "edit-profile-save-button";

const SAVE_ERROR =
  "Couldn't save your profile. Please check your connection and try again.";

let queryClient = createTestQueryClient();

const mount = async () => {
  queryClient = createTestQueryClient();
  await render(
    <QueryClientProvider client={queryClient}>
      <InAppLanguage>
        <EditProfileScreen />
      </InAppLanguage>
    </QueryClientProvider>
  );
  await settle(queryClient);
};

/** Leaves the screen and opens it again, reading the Profile afresh. */
const reopen = async () => {
  await screen.unmount();
  await mount();
};

/** Opens a field's wheel and taps `value` on it. */
const pick = async (field: string, value: number) => {
  await fireEvent.press(screen.getByRole("button", { name: field }));
  await fireEvent.press(screen.getByTestId(`wheel-${value}`));
};

const save = async () => {
  await fireEvent.press(screen.getByTestId(SAVE));
  await settle(queryClient);
};

/** Opens the menu of the row named `row` and picks `item` in it. */
const choose = async (row: string, item: string) => {
  await fireEvent.press(screen.getByRole("button", { name: row }));
  await fireEvent.press(screen.getByRole("menuitem", { name: item }));
};

/** What the row named `row` shows. */
const shown = (field: string) =>
  screen.getByTestId(`training-${field}-value`, {
    includeHiddenElements: true,
  });

/** Every write, with its body. */
const writes = () =>
  fakePublicApi.requests
    .filter(({ route }) => route !== PROFILE_GET)
    .map(({ body, route }) => ({ body, route }));

const SAVED = {
  experience_level: "intermediate",
  frequency: 4,
  goal: "muscle-gain",
  place: "gym",
  workout_duration: 60,
} as const;

describe("Edit Profile's Training section", () => {
  beforeEach(() => {
    setDeviceLanguages(["en-GB"]);
    fakeClerk.setUser({ firstName: "Tony", lastName: "Stark" });
    backend.reset();
  });

  it("shows Not Set for every answer a Profile hasn't got", async () => {
    backend.seedProfile(FAKE_USER_ID);
    await mount();

    expect(screen.getByText("Training")).toBeTruthy();

    for (const field of [
      "goal",
      "experience_level",
      "frequency",
      "workout_duration",
      "place",
    ]) {
      expect(shown(field)).toHaveTextContent("Not Set");
    }

    expect(screen.getByTestId(SAVE)).toBeDisabled();
  });

  it("shows each saved answer, checked in its menu", async () => {
    backend.seedProfile(FAKE_USER_ID, SAVED);
    await mount();

    expect(shown("goal")).toHaveTextContent("Gain Muscle");
    expect(shown("experience_level")).toHaveTextContent("Intermediate");
    expect(shown("frequency")).toHaveTextContent("4");
    expect(shown("workout_duration")).toHaveTextContent("60 min");
    expect(shown("place")).toHaveTextContent("Gym");

    await fireEvent.press(screen.getByRole("button", { name: "Goal" }));

    expect(
      screen.getByRole("menuitem", { name: "Gain Muscle" })
    ).toBeSelected();
    expect(
      screen.getByRole("menuitem", { name: "Lose Weight" })
    ).not.toBeSelected();
    expect(
      screen.getByRole("menuitem", { name: "Not Set" })
    ).not.toBeSelected();
  });

  it("reads each row's label and value and says it opens a menu", async () => {
    backend.seedProfile(FAKE_USER_ID, {
      goal: "fat-loss",
      workout_duration: 45,
    });
    await mount();

    expect(
      screen.getByRole("button", { name: "Goal" })
    ).toHaveAccessibilityValue({
      text: "Lose Weight",
    });
    expect(
      screen.getByRole("button", { name: "Workout duration" })
    ).toHaveAccessibilityValue({ text: "45 minutes" });
    expect(
      screen.getByRole("button", { name: "Days a week" })
    ).toHaveAccessibilityValue({ text: "Not Set" });

    for (const name of [
      "Goal",
      "Experience",
      "Days a week",
      "Workout duration",
      "Place",
    ]) {
      expect(screen.getByRole("button", { name })).toHaveProp(
        "accessibilityHint",
        "Opens a menu"
      );
    }
  });

  it("sets every answer, sends only those and shows them after opening the screen again", async () => {
    backend.seedProfile(FAKE_USER_ID);
    await mount();

    await choose("Goal", "Recomposition");
    await choose("Experience", "Beginner");
    await choose("Days a week", "5");
    await choose("Workout duration", "90 min");
    await choose("Place", "Home");
    await save();

    expect(writes()).toEqual([
      {
        body: {
          experience_level: "beginner",
          frequency: 5,
          goal: "recomposition",
          place: "home",
          workout_duration: 90,
        },
        route: PROFILE_PATCH,
      },
    ]);
    expect(backend.profile(FAKE_USER_ID)).toMatchObject({
      age: 30,
      experience_level: "beginner",
      frequency: 5,
      goal: "recomposition",
      place: "home",
      workout_duration: 90,
    });

    await reopen();

    expect(shown("goal")).toHaveTextContent("Recomposition");
    expect(shown("frequency")).toHaveTextContent("5");
    expect(shown("workout_duration")).toHaveTextContent("90 min");
  });

  it("changes one answer and sends only that one", async () => {
    backend.seedProfile(FAKE_USER_ID, SAVED);
    await mount();

    await choose("Place", "Home");
    await save();

    expect(writes()).toEqual([
      { body: { place: "home" }, route: PROFILE_PATCH },
    ]);
    expect(backend.profile(FAKE_USER_ID)).toMatchObject({
      ...SAVED,
      place: "home",
    });
  });

  it("clears an answer with Not Set, which stays cleared after opening the screen again", async () => {
    backend.seedProfile(FAKE_USER_ID, SAVED);
    await mount();

    await choose("Goal", "Not Set");

    expect(shown("goal")).toHaveTextContent("Not Set");

    await save();

    expect(writes()).toEqual([{ body: { goal: null }, route: PROFILE_PATCH }]);
    expect(backend.profile(FAKE_USER_ID)?.goal).toBeNull();

    await reopen();

    expect(shown("goal")).toHaveTextContent("Not Set");
    expect(shown("place")).toHaveTextContent("Gym");
  });

  it("keeps Save off until an answer differs from the saved one", async () => {
    backend.seedProfile(FAKE_USER_ID, SAVED);
    await mount();

    await choose("Days a week", "4");

    expect(screen.getByTestId(SAVE)).toBeDisabled();

    await choose("Days a week", "3");

    expect(screen.getByTestId(SAVE)).toBeEnabled();

    // Back to the saved answer: nothing to save.
    await choose("Days a week", "4");

    expect(screen.getByTestId(SAVE)).toBeDisabled();

    // Not Set over an answer never given changes nothing either.
    await choose("Goal", "Not Set");
    await choose("Goal", "Gain Muscle");

    expect(screen.getByTestId(SAVE)).toBeDisabled();
  });

  it("sends no answer when only the name changed", async () => {
    backend.seedProfile(FAKE_USER_ID, SAVED);
    await mount();

    await fireEvent.changeText(
      screen.getByTestId("edit-profile-first-name-input"),
      "Anthony"
    );
    await save();

    expect(writes()).toEqual([]);
    expect(backend.profile(FAKE_USER_ID)).toMatchObject(SAVED);
  });

  it("shows a saved duration no menu offers as it is, and keeps it through an unrelated save", async () => {
    backend.seedProfile(FAKE_USER_ID, { workout_duration: 50 });
    await mount();

    expect(shown("workout_duration")).toHaveTextContent("50 min");

    await fireEvent.press(
      screen.getByRole("button", { name: "Workout duration" })
    );

    for (const item of screen.getAllByRole("menuitem")) {
      expect(item).not.toBeSelected();
    }

    await fireEvent.press(screen.getByRole("menuitem", { name: "Not Set" }));
    await choose("Workout duration", "60 min");
    await choose("Goal", "Lose Weight");
    await save();

    expect(writes()).toEqual([
      {
        body: { goal: "fat-loss", workout_duration: 60 },
        route: PROFILE_PATCH,
      },
    ]);
  });

  it("keeps what was picked when the save fails, then saves it on a retry", async () => {
    backend.seedProfile(FAKE_USER_ID);
    await mount();
    fakePublicApi.failNext(PROFILE_PATCH, { status: 503 });

    await choose("Goal", "Lose Weight");
    await save();

    expect(screen.getByText(SAVE_ERROR)).toBeTruthy();
    expect(shown("goal")).toHaveTextContent("Lose Weight");
    expect(backend.profile(FAKE_USER_ID)?.goal).toBeNull();

    await save();

    expect(backend.profile(FAKE_USER_ID)?.goal).toBe("fat-loss");
  });

  it("says how long to wait when the save was rate limited", async () => {
    backend.seedProfile(FAKE_USER_ID);
    await mount();
    fakePublicApi.failNext(PROFILE_PATCH, {
      retryAfterSeconds: 42,
      status: 429,
    });

    await choose("Place", "Gym");
    await save();

    expect(
      screen.getByText(
        "Couldn't save your profile. Too many requests: please try again in 42 s."
      )
    ).toBeTruthy();
    expect(shown("place")).toHaveTextContent("Gym");
  });

  it("never changes a Plan or the Weekly goal", async () => {
    backend.seedProfile(FAKE_USER_ID, SAVED);
    backend.seedPlan({
      frequency: 3,
      id: "plan-1",
      is_active: true,
      name: "Push Pull Legs",
      routines: [],
    });
    await mount();
    queryClient.setQueryData(ACTIVE_PLAN_QUERY_KEY, { frequency: 3 });
    queryClient.setQueryData(WEEKLY_GOALS_QUERY_KEY, { streak: 2 });

    await choose("Days a week", "6");
    await save();

    expect(writes()).toEqual([
      { body: { frequency: 6 }, route: PROFILE_PATCH },
    ]);
    expect(backend.plans[0]?.frequency).toBe(3);

    for (const key of [ACTIVE_PLAN_QUERY_KEY, WEEKLY_GOALS_QUERY_KEY]) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
    }
  });

  it("creates a Profile with the answers given, leaving the others out", async () => {
    await mount();

    await fireEvent.press(screen.getByLabelText("Female"));

    await pick("Age", 28);
    await pick("Weight", 62);
    await pick("Height", 168);
    await choose("Goal", "Gain Muscle");
    await save();

    expect(writes()).toEqual([
      {
        body: {
          age: 28,
          gender: "female",
          goal: "muscle-gain",
          height: 168,
          measurement_system: "metric",
          weight: 62,
        },
        route: PROFILE_PUT,
      },
    ]);
    expect(backend.profile(FAKE_USER_ID)).toMatchObject({
      goal: "muscle-gain",
      place: null,
    });
  });
});

describe("Edit Profile's Training section in Ukrainian", () => {
  beforeEach(() => {
    setDeviceLanguages(["uk-UA"]);
    fakeClerk.setUser({ firstName: "Тарас", lastName: "Шевченко" });
    backend.reset();
  });

  afterEach(async () => {
    // The next English test renders without the sync.
    await act(() => i18n.changeLanguage("en"));
  });

  it("shows, reads and saves the answers in the App language", async () => {
    backend.seedProfile(FAKE_USER_ID, {
      experience_level: "advanced",
      goal: "strength-performance",
      workout_duration: 60,
    });
    await mount();

    expect(screen.getByText("Тренування")).toBeTruthy();
    expect(shown("goal")).toHaveTextContent("Сила та результативність");
    expect(shown("experience_level")).toHaveTextContent("Досвідчений");
    expect(shown("workout_duration")).toHaveTextContent("60 хв");
    expect(shown("frequency")).toHaveTextContent("Не вказано");
    expect(
      screen.getByRole("button", { name: "Тривалість тренування" })
    ).toHaveAccessibilityValue({ text: "60 хвилин" });
    expect(screen.getByRole("button", { name: "Днів на тиждень" })).toHaveProp(
      "accessibilityHint",
      "Відкриває меню"
    );

    await choose("Місце", "Вдома");
    await choose("Тривалість тренування", "Не вказано");
    await fireEvent.press(screen.getByTestId(SAVE));
    await settle(queryClient);

    expect(writes()).toEqual([
      { body: { place: "home", workout_duration: null }, route: PROFILE_PATCH },
    ]);
  });
});
