/**
 * Onboarding's summary, "You're all set" (FIT-1331), behind the new
 * onboarding's flag, on the real expo-router over the fake Public API and the
 * fake Clerk User: every answer in its row, changed in a menu or on its wheel,
 * shown at once and saved to the Profile in the order the changes were made.
 * A failed save says so with Try Again (a rate limit gives the wait), Get my
 * plan never goes on before everything is saved, there's no way back, and the
 * next launch opens the Workout tab. In English and Ukrainian.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen, within } from "@testing-library/react-native";
import { router, Slot, Stack, useNavigationContainerRef } from "expo-router";
import { useEffect } from "react";
import { Text } from "react-native";

import AuthLayout from "~/app/auth/_layout";
import ProfileSavedSheet from "~/app/profile-saved";
import StartLayout from "~/app/start/_layout";
import WelcomeScreen from "~/app/start/index";
import SignedInScreen from "~/app/start/signed-in";
import SummaryAgeScreen from "~/app/start/summary/age";
import SummaryHeightScreen from "~/app/start/summary/height";
import SummaryScreen from "~/app/start/summary/index";
import SummaryWeightScreen from "~/app/start/summary/weight";
import AuthSync from "~/components/auth-sync";
import Authenticated from "~/components/authenticated";
import { useOpenOnboarding } from "~/hooks/open-onboarding";
import {
  profileChangesQueueOf,
  setProfileChanges,
} from "~/hooks/profile-change-queue";
import { useProfileQuery } from "~/hooks/queries/profiles";
import { useScreenEvents } from "~/hooks/screen-events";
import { overrideNewOnboarding } from "~/lib/new-onboarding";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { sentAnalytics } from "~/test-utils/fake-analytics";
import { clerkModule, fakeClerk } from "~/test-utils/fake-clerk";
import { FAKE_USER_ID } from "~/test-utils/fake-identity";
import { backend, fakePublicApi } from "~/test-utils/fake-public-api";
import { InAppLanguage } from "~/test-utils/in-app-language";
import {
  createTestQueryClient,
  settle,
  until,
} from "~/test-utils/query-client";
import { renderRouter } from "~/test-utils/render-router";
import { signInAs } from "~/test-utils/signed-in-user";

// Jest's window answers a text scale of 2, an accessibility size; each test
// says which layout it draws.
let mockStacked = false;

jest.mock("~/hooks/stacked-layout", () => ({
  useStackedLayout: () => mockStacked,
}));

// The real router; only a screen's native header is drawn, as plain views.
jest.mock("expo-router", () => {
  const actual =
    jest.requireActual<typeof import("expo-router")>("expo-router");

  const { stackWithStubHeaders } = jest.requireActual<
    typeof import("~/test-utils/router-stub")
  >("~/test-utils/router-stub");

  return { ...actual, Stack: stackWithStubHeaders(actual.Stack) };
});

// There is no app manifest under Jest to read the scheme from.
jest.mock("expo-linking", () => ({
  ...jest.requireActual<typeof import("expo-linking")>("expo-linking"),
  createURL: (path: string) => `fitme://${path}`,
}));

jest.mock("expo-web-browser", () => ({
  openBrowserAsync: jest.fn(),
  WebBrowserPresentationStyle: { AUTOMATIC: "automatic" },
}));

jest.mock("@clerk/expo", () => ({
  ...jest.requireActual<typeof import("~/test-utils/fake-clerk")>(
    "~/test-utils/fake-clerk"
  ).clerkModule,
  ...jest.requireActual<typeof import("~/test-utils/fake-sign-up")>(
    "~/test-utils/fake-sign-up"
  ).signUpHooks,
}));

jest.mock(
  "@clerk/expo/legacy",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-sign-up")>(
      "~/test-utils/fake-sign-up"
    ).legacyModule
);

jest.mock(
  "@clerk/expo/apple",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-sign-up")>(
      "~/test-utils/fake-sign-up"
    ).appleModule
);

jest.mock(
  "@clerk/expo/google",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-sign-up")>(
      "~/test-utils/fake-sign-up"
    ).googleModule
);

// Apple's native button, as a plain button with its spoken label.
jest.mock("expo-apple-authentication", () => {
  const { Pressable, Text: NativeText } =
    jest.requireActual<typeof import("react-native")>("react-native");

  const { createElement } = jest.requireActual<typeof import("react")>("react");

  return {
    AppleAuthenticationButton: ({
      accessibilityLabel,
      onPress,
      testID,
    }: {
      accessibilityLabel: string;
      onPress: () => void;
      testID: string;
    }) =>
      createElement(
        Pressable,
        { accessibilityLabel, accessibilityRole: "button", onPress, testID },
        createElement(NativeText, null, accessibilityLabel)
      ),
    AppleAuthenticationButtonStyle: { WHITE: 2 },
    AppleAuthenticationButtonType: { CONTINUE: 2 },
  };
});

jest.mock("react-native-keyboard-controller", () =>
  jest.requireActual("react-native-keyboard-controller/jest")
);

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

jest.mock("~/components/ui/dropdown-menu", () =>
  jest.requireActual("~/test-utils/dropdown-menu-stub")
);

jest.mock("~/components/ui/picker", () =>
  jest.requireActual("~/test-utils/picker-stub")
);

jest.mock(
  "react-native-purchases",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-revenuecat")>(
      "~/test-utils/fake-revenuecat"
    ).purchasesModule
);

jest.mock(
  "react-native-purchases-ui",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-revenuecat")>(
      "~/test-utils/fake-revenuecat"
    ).purchasesUiModule
);

const HOME = "(tabs)/index";
const PROFILE_SAVED = "profile-saved";
const WELCOME = "start/index";
const SUMMARY = "start/summary/index";
const PATCH = "PATCH /v1/profile";

const LANGUAGES = [
  {
    aboutYou: "About you",
    continue: "Continue",
    description: "Check your answers. Tap one to change it.",
    device: "en-US",
    getMyPlan: "Get my plan",
    height: "181 cm",
    menuHint: "Opens a menu",
    name: "English",
    picks: {
      experience_level: "Advanced",
      frequency: "6",
      gender: "Female",
      goal: "Lose Weight",
      place: "Home",
      workout_duration: "90 min",
    },
    // Each row's label, value and what VoiceOver reads for it, in order.
    rows: [
      ["Goal", "Gain Muscle", "Gain Muscle"],
      ["Experience", "Intermediate", "Intermediate"],
      ["Days a week", "4", "4"],
      ["Workout duration", "60 min", "60 minutes"],
      ["Place", "Gym", "Gym"],
      ["Gender", "Male", "Male"],
      ["Age", "31", "31 years old"],
      ["Height", "178 cm", "178 centimeters"],
      ["Weight", "82.5 kg", "82.5 kilograms"],
    ],
    saveError:
      "Couldn't save your profile. Please check your connection and try again.",
    saveRateLimited:
      "Couldn't save your profile. Too many requests: please try again in 30 s.",
    title: "You’re all set",
    training: "Training",
    tryAgain: "Try Again",
    wheelHint: "Opens a picker",
  },
  {
    aboutYou: "Про вас",
    continue: "Продовжити",
    description: "Перевірте відповіді. Торкніться будь-якої, щоб змінити.",
    device: "uk-UA",
    getMyPlan: "Отримати мій план",
    height: "181 см",
    menuHint: "Відкриває меню",
    name: "Ukrainian",
    picks: {
      experience_level: "Досвідчений",
      frequency: "6",
      gender: "Жінка",
      goal: "Схуднення",
      place: "Вдома",
      workout_duration: "90 хв",
    },
    rows: [
      ["Ціль", "Набір м’язової маси", "Набір м’язової маси"],
      ["Досвід", "Середній рівень", "Середній рівень"],
      ["Днів на тиждень", "4", "4"],
      ["Тривалість тренування", "60 хв", "60 хвилин"],
      ["Місце", "Спортзал", "Спортзал"],
      ["Стать", "Чоловік", "Чоловік"],
      ["Вік", "31", "31 рік"],
      ["Зріст", "178 см", "178 сантиметрів"],
      ["Вага", "82,5 кг", "82,5 кілограма"],
    ],
    saveError:
      "Не вдалося зберегти профіль. Перевірте з’єднання й спробуйте ще раз.",
    saveRateLimited:
      "Не вдалося зберегти профіль. Забагато запитів: спробуйте ще раз через 30 с.",
    title: "Усе готово",
    training: "Тренування",
    tryAgain: "Спробувати ще раз",
    wheelHint: "Відкриває вибір значення",
  },
] as const;

/** Each row's name in the tree, in the order of the questions. */
const ROWS = [
  "training-goal",
  "training-experience_level",
  "training-frequency",
  "training-workout_duration",
  "training-place",
  "summary-gender",
  "summary-age",
  "summary-height",
  "summary-weight",
] as const;

type Row = (typeof ROWS)[number];

/** The rows opening a menu; the rest open a wheel. */
const MENU_COUNT = 6;

const PROFILE = {
  age: 31,
  experience_level: "intermediate",
  frequency: 4,
  gender: "male",
  goal: "muscle-gain",
  height: 178,
  measurement_system: "metric",
  place: "gym",
  weight: 82.5,
  workout_duration: 60,
} as const;

let queryClient: QueryClient;
let navigation: ReturnType<typeof useNavigationContainerRef>;

const TabsStub = () => (
  <Authenticated>
    <Slot />
  </Authenticated>
);

/** The Workout tab, with Home's own rule for opening onboarding. */
const HomeStub = () => {
  // The app reads it from `@clerk/expo`, which is this.
  const { user } = clerkModule.useUser();
  const { data: profile } = useProfileQuery({ enabled: !!user });

  useOpenOnboarding(user?.id, profile);

  return <Text>Workout tab</Text>;
};

const FirstQuestionStub = () => <Text>First question</Text>;

const Layout = () => {
  const container = useNavigationContainerRef();

  useScreenEvents();

  useEffect(() => {
    navigation = container;
  }, [container]);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthSync />
      <InAppLanguage>
        <Stack screenOptions={{ headerShown: false }} />
      </InAppLanguage>
    </QueryClientProvider>
  );
};

/** Opens the app at `path`, the summary unless given. */
const launch = async (path = "/start/summary") => {
  queryClient = createTestQueryClient();
  await renderRouter(
    {
      "(tabs)/_layout": TabsStub,
      "(tabs)/index": HomeStub,
      _layout: Layout,
      "auth/_layout": AuthLayout,
      "profile-saved": ProfileSavedSheet,
      "start/_layout": StartLayout,
      "start/goal": FirstQuestionStub,
      "start/index": WelcomeScreen,
      "start/signed-in": SignedInScreen,
      "start/summary/age": SummaryAgeScreen,
      "start/summary/height": SummaryHeightScreen,
      "start/summary/index": SummaryScreen,
      "start/summary/weight": SummaryWeightScreen,
    },
    path
  );
  await settle(queryClient);
};

interface State {
  readonly routes: readonly { readonly name: string; readonly state?: State }[];
}

const screensIn = (state: State, parent = ""): string[] =>
  state.routes.flatMap(({ name, state: nested }) => {
    const route = `${parent}/${name}`;

    return nested ? screensIn(nested, route) : [route];
  });

/** Every screen open in the app, bottom to top. */
const openScreens = () =>
  // SAFETY: a nested state is only partial before its navigator has mounted, and it still has its `routes` then.
  screensIn(navigation.getRootState() as State).map((route) =>
    route.replace("/__root/", "")
  );

const saved = () => backend.profile(FAKE_USER_ID);

/** Every change sent, in order. */
const sent = () =>
  fakePublicApi.requests
    .filter(({ route }) => route === PATCH)
    .map(({ body }) => body);

/** What a row shows; a menu's row is drawn text VoiceOver doesn't read. */
const shown = (row: Row): unknown =>
  screen.getByTestId(`${row}-value`, { includeHiddenElements: true }).props
    .children;

/** Runs something outside the screen, whose requests may be held. */
const run = async (change: () => unknown) => {
  await act(async () => {
    await change();
  });
};

/** Picks `label` in a row's menu, without waiting for its save. */
const pick = async (row: Row, label: string) => {
  await fireEvent.press(screen.getByTestId(`${row}-menu`));
  await fireEvent.press(screen.getByRole("menuitem", { name: label }));
};

const press = async (name: string) => {
  await fireEvent.press(screen.getByRole("button", { name }));
  await settle(queryClient);
};

const open = async (row: Row) => {
  await fireEvent.press(screen.getByTestId(row));
  await settle(queryClient);
};

const switchTo = async (units: string) => {
  await fireEvent.press(screen.getByRole("tab", { name: units }));
};

const turn = async (wheel: string, value: number) => {
  await fireEvent(screen.getByTestId(wheel), "valueChange", value);
};

const goBack = async () => {
  await run(() => router.back());
  await settle(queryClient);
};

const signOut = async () => {
  await run(() => signInAs(null));
  await settle(queryClient);
};

/** Picks a new goal whose save is held; answers what lets it through. */
const holdGoal = async () => {
  const resume = fakePublicApi.pause(PATCH);
  await pick("training-goal", "Lose Weight");
  await until(() => fakePublicApi.count(PATCH) === 1);

  return resume;
};

const getMyPlanState = () =>
  screen.getByTestId("get-my-plan-button").props.accessibilityState;

beforeEach(() => {
  mockStacked = false;
  backend.reset();
  overrideNewOnboarding(true);
  // They have a promo code already, so Get my plan doesn't ask for one
  // (`onboarding-promo-sheet.test.tsx` covers the sheet).
  fakeClerk.setUser({
    creatorCode: { code: "TESTMIKE", name: "Mike" },
    id: FAKE_USER_ID,
  });
  signInAs(FAKE_USER_ID);
  backend.seedProfile(FAKE_USER_ID, PROFILE);
});

describe.each(LANGUAGES)("the summary in $name", (language) => {
  beforeEach(() => {
    setDeviceLanguages([language.device]);
  });

  it("shows every answer in the order it was asked, and says what each opens", async () => {
    await launch();

    expect(screen.getByRole("heading", { name: language.title })).toBeTruthy();
    expect(
      screen.getByRole("header", { name: language.training })
    ).toBeTruthy();
    expect(
      screen.getByRole("header", { name: language.aboutYou })
    ).toBeTruthy();

    expect(screen.getByText(language.description)).toBeTruthy();
    expect(ROWS.map(shown)).toEqual(language.rows.map(([, value]) => value));

    const rows = screen
      .getAllByRole("button")
      .filter(({ props }) => props.accessibilityLabel);

    expect(
      rows.map(({ props }) => [
        props.accessibilityLabel,
        props.accessibilityValue.text,
        props.accessibilityHint,
      ])
    ).toEqual(
      language.rows.map(([label, , spoken], index) => [
        label,
        spoken,
        index < MENU_COUNT ? language.menuHint : language.wheelHint,
      ])
    );
  });

  it("changes every menu's answer, shown at once and saved", async () => {
    await launch();
    const { picks } = language;

    await pick("training-goal", picks.goal);
    expect(shown("training-goal")).toBe(picks.goal);
    await pick("training-experience_level", picks.experience_level);
    await pick("training-frequency", picks.frequency);
    await pick("training-workout_duration", picks.workout_duration);
    await pick("training-place", picks.place);
    await pick("summary-gender", picks.gender);

    expect(ROWS.slice(0, MENU_COUNT).map(shown)).toEqual([
      picks.goal,
      picks.experience_level,
      picks.frequency,
      picks.workout_duration,
      picks.place,
      picks.gender,
    ]);

    await settle(queryClient);

    expect(saved()).toMatchObject({
      ...PROFILE,
      experience_level: "advanced",
      frequency: 6,
      gender: "female",
      goal: "fat-loss",
      place: "home",
      workout_duration: 90,
    });
    expect(sent()).toHaveLength(MENU_COUNT);
  });

  it("changes age, height and weight on their wheels, shown and saved", async () => {
    await launch();
    await open("summary-age");
    expect(openScreens()).toEqual([SUMMARY, "start/summary/age"]);
    // The wheel alone: no progress.
    expect(screen.queryByText("7/9")).toBeNull();
    await turn("age-wheel", 40);
    await press(language.continue);
    expect(openScreens()).toEqual([SUMMARY]);
    expect(shown("summary-age")).toBe("40");

    await open("summary-height");
    await turn("height-wheel", 181);
    await press(language.continue);
    expect(shown("summary-height")).toBe(language.height);

    await open("summary-weight");
    await turn("weight-wheel", 90);
    await press(language.continue);

    expect(saved()).toMatchObject({
      ...PROFILE,
      age: 40,
      height: 181,
      weight: 90,
    });
    expect(sentAnalytics.screens()).toEqual(
      expect.arrayContaining([
        "/start/summary",
        "/start/summary/age",
        "/start/summary/height",
        "/start/summary/weight",
      ])
    );
  });

  it("says a change wasn't saved, and Try Again saves it", async () => {
    fakePublicApi.failNext(PATCH, { status: 500 });
    await launch();
    await pick("training-goal", language.picks.goal);
    await settle(queryClient);

    expect(screen.getByText(language.saveError)).toBeTruthy();
    expect(shown("training-goal")).toBe(language.picks.goal);
    expect(saved()).toMatchObject(PROFILE);

    await press(language.tryAgain);

    expect(screen.queryByText(language.saveError)).toBeNull();
    expect(shown("training-goal")).toBe(language.picks.goal);
    expect(saved()).toMatchObject({ ...PROFILE, goal: "fat-loss" });
  });

  it("gives the wait for a rate-limited save", async () => {
    fakePublicApi.failNext(PATCH, { status: 429 });
    await launch();
    await pick("training-goal", language.picks.goal);
    await settle(queryClient);

    expect(screen.getByText(language.saveRateLimited)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: language.tryAgain })
    ).toBeTruthy();
  });

  it("goes on to the Workout tab with Get my plan", async () => {
    await launch();
    await press(language.getMyPlan);

    expect(openScreens()).toEqual([HOME, PROFILE_SAVED]);
    expect(screen.queryByText("Today’s onboarding")).toBeNull();
    expect(sent()).toEqual([]);
  });
});

describe("the summary's units", () => {
  it("changes both height and weight when a wheel switches them", async () => {
    await launch();
    await open("summary-height");
    await switchTo("Feet and inches");
    await turn("height-inches-wheel", 11);
    await press("Continue");

    expect(shown("summary-height")).toBe("5′ 11″");
    expect(shown("summary-weight")).toBe("181.88 lbs");
    expect(
      screen.getByTestId("summary-height").props.accessibilityValue.text
    ).toBe("5 feet 11 inches");
    expect(saved()).toMatchObject({
      ...PROFILE,
      height: 71,
      measurement_system: "us",
      weight: 181.88,
    });

    // And back, from the other wheel.
    await open("summary-weight");
    await switchTo("Kilograms");
    await press("Continue");

    expect(shown("summary-weight")).toBe("82 kg");
    expect(shown("summary-height")).toBe("180.34 cm");
    expect(saved()).toMatchObject({
      height: 180.34,
      measurement_system: "metric",
      weight: 82,
    });
  });

  it("shows both converted before the switch is saved", async () => {
    await launch();
    const resume = fakePublicApi.pause(PATCH);
    await open("summary-weight");
    await switchTo("Pounds");
    await fireEvent.press(screen.getByRole("button", { name: "Continue" }));
    await until(() => fakePublicApi.count(PATCH) === 1);

    expect(shown("summary-weight")).toBe("182 lbs");
    expect(shown("summary-height")).toBe("5′ 10″");
    expect(saved()).toMatchObject(PROFILE);

    await run(resume);
    await settle(queryClient);

    expect(shown("summary-weight")).toBe("182 lbs");
    expect(shown("summary-height")).toBe("5′ 10″");
  });

  it("saves imperial units as uk on a phone in the United Kingdom", async () => {
    setDeviceLanguages(["en-GB"]);
    await launch();
    await open("summary-weight");
    await switchTo("Pounds");
    await press("Continue");

    expect(saved()).toMatchObject({ measurement_system: "uk", weight: 182 });
  });

  it("changes nothing when the wheel is left alone, or left without Continue", async () => {
    await launch();
    await open("summary-weight");
    await press("Continue");

    // There and back again is nothing changed.
    await open("summary-weight");
    await switchTo("Pounds");
    await switchTo("Kilograms");
    await press("Continue");

    await open("summary-weight");
    await switchTo("Pounds");
    await turn("weight-wheel", 200);
    await goBack();

    expect(openScreens()).toEqual([SUMMARY]);
    expect(shown("summary-weight")).toBe("82.5 kg");
    expect(shown("summary-height")).toBe("178 cm");
    expect(sent()).toEqual([]);
  });

  it("keeps an unsaved weight in the units it was picked in through a switch", async () => {
    fakePublicApi.failNext(PATCH, "network");
    await launch();
    await open("summary-weight");
    await turn("weight-wheel", 90);
    await press("Continue");

    // Failing again, with the switch now waiting behind it.
    fakePublicApi.failNext(PATCH, "network");
    await open("summary-height");
    await switchTo("Feet and inches");
    await press("Continue");

    expect(shown("summary-weight")).toBe("198.42 lbs");
    expect(saved()).toMatchObject(PROFILE);

    await press("Try Again");

    expect(shown("summary-weight")).toBe("198.42 lbs");
    expect(saved()).toMatchObject({
      height: 70,
      measurement_system: "us",
      weight: 198.42,
    });
  });
});

describe("saving the summary's changes", () => {
  it("saves two quick changes one after the other, the last one last", async () => {
    await launch();
    const resume = await holdGoal();
    await pick("training-goal", "Recomposition");

    // The second waits for the first, and shows meanwhile.
    expect(sent()).toEqual([{ goal: "fat-loss" }]);
    expect(shown("training-goal")).toBe("Recomposition");

    await run(resume);
    await settle(queryClient);

    expect(sent()).toEqual([{ goal: "fat-loss" }, { goal: "recomposition" }]);
    expect(saved()).toMatchObject({ goal: "recomposition" });
    expect(shown("training-goal")).toBe("Recomposition");
  });

  it.each([
    { isStacked: false, where: "over Get my plan" },
    {
      isStacked: true,
      where: "with the answers at the accessibility text sizes",
    },
  ])("says a failed save $where", async ({ isStacked }) => {
    mockStacked = isStacked;
    fakePublicApi.failNext(PATCH, { status: 500 });
    await launch();
    await pick("training-goal", "Lose Weight");
    await settle(queryClient);

    expect(screen.getAllByRole("button", { name: "Try Again" })).toHaveLength(
      1
    );
    expect(
      within(screen.getByTestId("summary-answers")).queryAllByRole("button", {
        name: "Try Again",
      })
    ).toHaveLength(isStacked ? 1 : 0);

    await press("Try Again");

    expect(saved()).toMatchObject({ goal: "fat-loss" });
  });

  it("tries again with the next change, in order, after a lost answer", async () => {
    fakePublicApi.failNext(PATCH, "lost");
    await launch();
    await pick("training-goal", "Lose Weight");
    await settle(queryClient);
    expect(screen.getByRole("button", { name: "Try Again" })).toBeTruthy();

    await pick("training-goal", "Recomposition");
    await settle(queryClient);

    expect(screen.queryByRole("button", { name: "Try Again" })).toBeNull();
    expect(saved()).toMatchObject({ goal: "recomposition" });
    expect(shown("training-goal")).toBe("Recomposition");
  });

  it("sends nothing for the answer already there", async () => {
    await launch();
    await pick("training-goal", "Gain Muscle");
    await pick("summary-gender", "Male");
    await settle(queryClient);

    expect(sent()).toEqual([]);
  });

  it("keeps showing a saved change when the Profile can't be read again", async () => {
    await launch();
    const resume = await holdGoal();

    // A read landed while the change was on its way, so its answer is
    // checked by another one, which fails.
    await run(() =>
      queryClient.refetchQueries({ queryKey: useProfileQuery.getKey() })
    );
    fakePublicApi.failNext("GET /v1/profile", "network");
    await run(resume);
    await settle(queryClient);

    expect(saved()).toMatchObject({ goal: "fat-loss" });
    expect(shown("training-goal")).toBe("Lose Weight");
  });

  it("keeps what a newer read brought when it puts a saved change back", async () => {
    await launch();
    const resume = await holdGoal();

    // Changed on another device, and read while this change was on its way.
    backend.profiles = [];
    backend.seedProfile(FAKE_USER_ID, { ...PROFILE, age: 41 });
    await run(() =>
      queryClient.refetchQueries({ queryKey: useProfileQuery.getKey() })
    );
    fakePublicApi.failNext("GET /v1/profile", "network");
    await run(resume);
    await settle(queryClient);

    expect(shown("training-goal")).toBe("Lose Weight");
    expect(shown("summary-age")).toBe("41");
    expect(
      queryClient.getQueryState(useProfileQuery.getKey())?.isInvalidated
    ).toBe(true);
  });
});

describe("Get my plan", () => {
  it("waits for a change still being saved", async () => {
    await launch();
    const resume = await holdGoal();
    await fireEvent.press(screen.getByRole("button", { name: "Get my plan" }));

    expect(openScreens()).toEqual([SUMMARY]);
    expect(getMyPlanState()).toMatchObject({ busy: true });

    await run(resume);
    await settle(queryClient);

    expect(saved()).toMatchObject({ goal: "fat-loss" });
    expect(openScreens()).toEqual([HOME, PROFILE_SAVED]);
  });

  it("stays while a change can't be saved, and goes on once it is", async () => {
    fakePublicApi.failNext(PATCH, "network");
    await launch();
    await pick("training-goal", "Lose Weight");
    await settle(queryClient);

    fakePublicApi.failNext(PATCH, "network");
    await press("Get my plan");

    expect(openScreens()).toEqual([SUMMARY]);
    expect(getMyPlanState()).toMatchObject({ busy: false });
    expect(screen.getByRole("button", { name: "Try Again" })).toBeTruthy();
    expect(saved()).toMatchObject(PROFILE);

    await press("Get my plan");

    expect(saved()).toMatchObject({ goal: "fat-loss" });
    expect(openScreens()).toEqual([HOME, PROFILE_SAVED]);
  });

  it("is taken back by opening a wheel while it waits", async () => {
    await launch();
    const resume = await holdGoal();
    await fireEvent.press(screen.getByRole("button", { name: "Get my plan" }));
    await fireEvent.press(screen.getByTestId("summary-age"));
    await run(resume);
    await settle(queryClient);

    expect(openScreens()).toEqual([SUMMARY, "start/summary/age"]);

    await press("Continue");
    expect(openScreens()).toEqual([SUMMARY]);
    expect(getMyPlanState()).toMatchObject({ busy: false });
  });

  it("stays taken back when the wheel closes before the save lands", async () => {
    await launch();
    const resume = await holdGoal();
    await fireEvent.press(screen.getByRole("button", { name: "Get my plan" }));
    await fireEvent.press(screen.getByTestId("summary-age"));
    await fireEvent.press(screen.getByRole("button", { name: "Continue" }));
    expect(openScreens()).toEqual([SUMMARY]);
    expect(getMyPlanState()).toMatchObject({ busy: false });

    await run(resume);
    await settle(queryClient);

    expect(saved()).toMatchObject({ goal: "fat-loss" });
    expect(openScreens()).toEqual([SUMMARY]);
  });
});

describe("getting to and from the summary", () => {
  it("has no way back but Get my plan", async () => {
    await launch("/");
    await run(() => router.push("/start/summary"));
    await settle(queryClient);
    await goBack();

    expect(openScreens()).toEqual([HOME, SUMMARY]);

    await press("Get my plan");

    expect(openScreens()).toEqual([HOME, PROFILE_SAVED]);
  });

  it("is the Workout tab at the next launch, with no onboarding", async () => {
    await launch("/");

    expect(openScreens()).toEqual([HOME]);
  });

  it("goes to Welcome when the session ends", async () => {
    await launch();
    await signOut();

    expect(openScreens()).toEqual([WELCOME]);
  });

  it("is Welcome for a link opened signed out", async () => {
    signInAs(null);
    await launch();

    expect(openScreens()).toEqual([WELCOME]);
  });

  it("goes to Welcome when the session ends on a wheel", async () => {
    await launch();
    await open("summary-height");
    await signOut();

    expect(openScreens()).toEqual([WELCOME]);
  });

  it("never saves a change once another User has signed in", async () => {
    fakePublicApi.failNext(PATCH, "network");
    await launch();
    await pick("training-goal", "Lose Weight");
    await settle(queryClient);
    await signOut();
    await run(() => {
      fakeClerk.setUser({ id: "user_other" });
      signInAs("user_other");
    });
    await settle(queryClient);

    expect(sent()).toEqual([{ goal: "fat-loss" }]);
    expect(saved()).toMatchObject(PROFILE);
  });

  it("never holds a User up with changes another one left behind", async () => {
    await launch();
    // Left without a sign-out in between, which would have dropped them.
    setProfileChanges(profileChangesQueueOf("user_other"), {
      changes: [{ goal: "fat-loss" }],
      failure: new Error("Not saved"),
    });
    await press("Get my plan");

    expect(sent()).toEqual([]);
    expect(openScreens()).toEqual([HOME, PROFILE_SAVED]);
  });

  it("shows a failed read of the Profile with Try Again", async () => {
    fakePublicApi.failNext("GET /v1/profile", "network");
    await launch();

    expect(
      screen.getByText(
        "Couldn't load your profile. Please check your connection and try again."
      )
    ).toBeTruthy();

    await press("Try Again");

    expect(shown("training-goal")).toBe("Gain Muscle");
  });

  it("asks a User with no Profile, through the landing", async () => {
    backend.reset();
    await launch();

    expect(openScreens()).toEqual([HOME, "start/goal"]);
  });

  it("opens for a link to one of its wheels", async () => {
    await launch("/start/summary/age");

    expect(openScreens()).toEqual([SUMMARY]);
    expect(
      screen.getByRole("heading", { name: "You’re all set" })
    ).toBeTruthy();
  });
});
