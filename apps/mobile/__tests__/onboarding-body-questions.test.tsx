/**
 * The new onboarding's questions for age, height and weight (FIT-1328),
 * behind its flag, on the real expo-router: each a wheel starting on a value
 * (28 years; height and weight by the gender confirmed before), confirmed
 * only by Continue, and height and weight sharing one unit setting that
 * starts from the phone's region and converts what was picked. On a metric,
 * a US and a UK phone, in English and Ukrainian.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen } from "@testing-library/react-native";
import {
  router,
  Slot,
  Stack,
  useNavigationContainerRef,
  usePathname,
} from "expo-router";
import { useEffect } from "react";
import { Text } from "react-native";

import AuthLayout from "~/app/auth/_layout";
import StartLayout from "~/app/start/_layout";
import AgeQuestionScreen from "~/app/start/age";
import DaysQuestionScreen from "~/app/start/days";
import ExperienceQuestionScreen from "~/app/start/experience";
import GenderQuestionScreen from "~/app/start/gender";
import GoalQuestionScreen from "~/app/start/goal";
import HeightQuestionScreen from "~/app/start/height";
import WelcomeScreen from "~/app/start/index";
import LengthQuestionScreen from "~/app/start/length";
import PlaceQuestionScreen from "~/app/start/place";
import WeightQuestionScreen from "~/app/start/weight";
import Authenticated from "~/components/authenticated";
import { useScreenEvents } from "~/hooks/screen-events";
import { overrideNewOnboarding } from "~/lib/new-onboarding";
import {
  confirmedOnboardingAnswers,
  forgetOnboardingDraft,
  readOnboardingDraft,
  updateOnboardingDraft,
  withAnswer,
} from "~/lib/onboarding-draft";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { sentAnalytics } from "~/test-utils/fake-analytics";
import { InAppLanguage } from "~/test-utils/in-app-language";
import { createTestQueryClient, settle } from "~/test-utils/query-client";
import { renderRouter } from "~/test-utils/render-router";
import { signInAs } from "~/test-utils/signed-in-user";

// The real router; only a screen's native header is drawn, as plain views,
// so the progress in it can be read.
jest.mock("expo-router", () => {
  const actual =
    jest.requireActual<typeof import("expo-router")>("expo-router");

  const { createElement } = jest.requireActual<typeof import("react")>("react");

  const { StackScreenStub } = jest.requireActual<
    typeof import("~/test-utils/router-stub")
  >("~/test-utils/router-stub");

  const TestStack = (props: Parameters<typeof actual.Stack>[0]) =>
    createElement(actual.Stack, props);

  TestStack.Screen = StackScreenStub;

  return { ...actual, Stack: TestStack };
});

// There is no app manifest under Jest to read the scheme from.
jest.mock("expo-linking", () => ({
  ...jest.requireActual<typeof import("expo-linking")>("expo-linking"),
  createURL: (path: string) => `fitme://${path}`,
}));

jest.mock(
  "@clerk/expo",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-clerk")>(
      "~/test-utils/fake-clerk"
    ).clerkModule
);

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

jest.mock("~/components/ui/picker", () =>
  jest.requireActual("~/test-utils/picker-stub")
);

const WELCOME = "start/index";
const GOAL = "start/goal";
const EXPERIENCE = "start/experience";
const DAYS = "start/days";
const LENGTH = "start/length";
const PLACE = "start/place";
const GENDER = "start/gender";
const AGE = "start/age";
const HEIGHT = "start/height";
const WEIGHT = "start/weight";

let queryClient: QueryClient;
let navigation: ReturnType<typeof useNavigationContainerRef>;
let pathname: string;

const TabsStub = () => (
  <Authenticated>
    <Slot />
  </Authenticated>
);

const HomeStub = () => <Text>Workout tab</Text>;
const AccountStub = () => <Text>Create your account</Text>;

const Layout = () => {
  const container = useNavigationContainerRef();
  const shown = usePathname();

  useScreenEvents();

  useEffect(() => {
    navigation = container;
    pathname = shown;
  }, [container, shown]);

  return (
    <QueryClientProvider client={queryClient}>
      <InAppLanguage>
        <Stack screenOptions={{ headerShown: false }} />
      </InAppLanguage>
    </QueryClientProvider>
  );
};

const launch = async () => {
  queryClient = createTestQueryClient();
  await renderRouter(
    {
      "(tabs)/_layout": TabsStub,
      "(tabs)/index": HomeStub,
      _layout: Layout,
      "auth/_layout": AuthLayout,
      "auth/index": WelcomeScreen,
      "start/_layout": StartLayout,
      "start/account": AccountStub,
      "start/age": AgeQuestionScreen,
      "start/days": DaysQuestionScreen,
      "start/experience": ExperienceQuestionScreen,
      "start/gender": GenderQuestionScreen,
      "start/goal": GoalQuestionScreen,
      "start/height": HeightQuestionScreen,
      "start/index": WelcomeScreen,
      "start/length": LengthQuestionScreen,
      "start/place": PlaceQuestionScreen,
      "start/weight": WeightQuestionScreen,
    },
    "/"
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

const press = async (name: string | RegExp) => {
  await fireEvent.press(screen.getByRole("button", { name }));
  await settle(queryClient);
};

const pickTab = async (name: string) => {
  await fireEvent.press(screen.getByRole("tab", { name }));
  await settle(queryClient);
};

const goBack = async () => {
  await act(async () => {
    router.back();
    await Promise.resolve();
  });
  await settle(queryClient);
};

const wheel = (testID: string) => screen.getByTestId(testID);

const turn = async (testID: string, value: number) => {
  await fireEvent(wheel(testID), "valueChange", value);
  await settle(queryClient);
};

const stoodOn = (testID: string) =>
  wheel(testID).props.accessibilityValue as {
    max: number;
    min: number;
    now: number;
    text: string;
  };

const tabSelected = (name: string) =>
  screen.getByRole("tab", { name }).props.accessibilityState?.selected;

const draft = () => readOnboardingDraft(null);

const confirmed = () => {
  const current = draft();

  return current && confirmedOnboardingAnswers(current);
};

/**
 * The six questions before age confirmed, as if the User had answered them,
 * the gender given (or none, for a User who never confirmed one).
 */
const answeredUpToGender = (gender: "female" | "male" | null) => {
  updateOnboardingDraft(null, (current) => {
    let answered = withAnswer(current, "goal", "muscle-gain", {
      confirmed: true,
    });

    answered = withAnswer(answered, "experience_level", "intermediate", {
      confirmed: true,
    });
    answered = withAnswer(answered, "frequency", 4, { confirmed: true });
    answered = withAnswer(answered, "workout_duration", 60, {
      confirmed: true,
    });
    answered = withAnswer(answered, "place", "gym", { confirmed: true });

    return gender === null
      ? withAnswer(answered, "gender", "female", { confirmed: false })
      : withAnswer(answered, "gender", gender, { confirmed: true });
  });
};

/** Opens onboarding from Get started, which goes on from age. */
const toAge = async (
  gender: "female" | "male" | null = "male",
  getStarted = "Get started"
) => {
  answeredUpToGender(gender);
  await launch();
  await press(getStarted);
};

beforeEach(() => {
  signInAs(null);
  forgetOnboardingDraft();
  overrideNewOnboarding(true);
});

describe("age", () => {
  it("starts on 28, from 10 to 120 years, with Continue on", async () => {
    await toAge();

    expect(pathname).toBe("/start/age");
    expect(openScreens()).toEqual([
      WELCOME,
      GOAL,
      EXPERIENCE,
      DAYS,
      LENGTH,
      PLACE,
      GENDER,
      AGE,
    ]);
    expect(
      screen.getByRole("heading", { name: "How old are you?" })
    ).toBeTruthy();
    expect(
      screen.getByText("You can change this later in Profile.")
    ).toBeTruthy();
    expect(screen.getByLabelText("Question 7 of 9")).toBeTruthy();
    expect(stoodOn("age-wheel")).toEqual({
      max: 120,
      min: 10,
      now: 28,
      text: "28 years old",
    });
    expect(wheel("age-wheel")).toHaveProp(
      "accessibilityLabel",
      "How old are you?"
    );
    expect(wheel("age-wheel").props.accessibilityHint).toMatch(
      /^10 years\|11 years\|/u
    );
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    expect(draft()?.answers.age).toBeUndefined();
  });

  it("keeps a turn unconfirmed until Continue, then goes on to height", async () => {
    await toAge();
    await turn("age-wheel", 41);

    expect(stoodOn("age-wheel").text).toBe("41 years old");
    expect(draft()?.answers.age).toEqual({ confirmed: null, picked: 41 });

    await press("Continue");

    expect(draft()?.answers.age).toEqual({ confirmed: 41, picked: 41 });
    expect(pathname).toBe("/start/height");
  });

  it("hides the room it keeps for the unit tabs from VoiceOver", async () => {
    await toAge();

    expect(screen.queryByRole("tab")).toBeNull();
    expect(
      screen.getAllByRole("tab", { includeHiddenElements: true })
    ).toHaveLength(2);
  });
});

describe("height and weight on a metric phone", () => {
  beforeEach(() => {
    setDeviceLanguages(["en-DE"]);
  });

  it("starts on 178 cm and 80 kg for men", async () => {
    await toAge("male");
    await press("Continue");

    expect(
      screen.getByRole("heading", { name: "How tall are you?" })
    ).toBeTruthy();
    expect(screen.getByLabelText("Question 8 of 9")).toBeTruthy();
    expect(tabSelected("Centimeters")).toBe(true);
    expect(tabSelected("Feet and inches")).toBe(false);
    expect(stoodOn("height-wheel")).toEqual({
      max: 300,
      min: 1,
      now: 178,
      text: "178 centimeters",
    });

    await press("Continue");

    expect(
      screen.getByRole("heading", { name: "What’s your weight?" })
    ).toBeTruthy();
    expect(
      screen.getByText("You can update it anytime in Profile.")
    ).toBeTruthy();
    expect(screen.getByLabelText("Question 9 of 9")).toBeTruthy();
    expect(tabSelected("Kilograms")).toBe(true);
    expect(stoodOn("weight-wheel")).toEqual({
      max: 1000,
      min: 1,
      now: 80,
      text: "80 kilograms",
    });
  });

  it("starts on 165 cm and 65 kg for women", async () => {
    await toAge("female");
    await press("Continue");
    expect(stoodOn("height-wheel").now).toBe(165);

    await press("Continue");
    expect(stoodOn("weight-wheel").now).toBe(65);
  });

  it("starts on the men's values without a confirmed gender", async () => {
    // Gender only picked, never confirmed; height opened as the summary will.
    answeredUpToGender(null);
    await launch();
    await act(async () => {
      router.push("/start/height");
      await Promise.resolve();
    });
    await settle(queryClient);

    expect(stoodOn("height-wheel").now).toBe(178);

    await press("Continue");
    expect(stoodOn("weight-wheel").now).toBe(80);
  });

  it("confirms the starting values on Continue, in metric, then goes to sign-up", async () => {
    await toAge("male");
    await press("Continue");
    await press("Continue");
    await press("Continue");

    expect(pathname).toBe("/start/account");
    expect(openScreens().slice(-4)).toEqual([
      AGE,
      HEIGHT,
      WEIGHT,
      "start/account",
    ]);
    expect(draft()?.measurementSystem).toBe("metric");
    expect(confirmed()).toEqual(
      expect.objectContaining({ age: 28, height: 178, weight: 80 })
    );
  });

  it("confirms nothing and writes nothing when the User leaves another way", async () => {
    await toAge("male");
    await press("Continue");
    await goBack();

    expect(draft()?.answers.height).toBeUndefined();
    expect(draft()?.measurementSystem).toBeNull();

    await press("Continue");
    await turn("height-wheel", 183);
    await goBack();

    expect(draft()?.answers.height).toEqual({ confirmed: null, picked: 183 });
  });

  it("converts what was picked into the other units, and back to the same number", async () => {
    await toAge("male");
    await press("Continue");
    await turn("height-wheel", 180);
    await pickTab("Feet and inches");

    expect(tabSelected("Feet and inches")).toBe(true);
    // 180 cm is 70.87 in, shown as 5 ft 11 in.
    expect(stoodOn("height-feet-wheel")).toEqual(
      expect.objectContaining({ now: 5, text: "5 feet 11 inches" })
    );
    expect(stoodOn("height-inches-wheel").now).toBe(11);
    expect(draft()?.measurementSystem).toBe("us");

    await pickTab("Centimeters");

    expect(stoodOn("height-wheel").now).toBe(180);
    expect(draft()?.answers.height?.picked).toBeCloseTo(180, 10);
    expect(draft()?.measurementSystem).toBe("metric");
  });

  it("confirms the whole number shown after a conversion", async () => {
    await toAge("male");
    await press("Continue");
    await turn("height-wheel", 180);
    await pickTab("Feet and inches");
    await press("Continue");

    // 180 cm is 70.87 in, shown as 5 ft 11 in: 71 is what's confirmed.
    expect(draft()?.answers.height).toEqual({ confirmed: 71, picked: 71 });
  });

  it("switches weight with height, and height with weight, both ways", async () => {
    await toAge("male");
    await press("Continue");
    await pickTab("Feet and inches");
    await press("Continue");

    expect(tabSelected("Pounds")).toBe(true);
    expect(stoodOn("weight-wheel")).toEqual(
      expect.objectContaining({ max: 1000, min: 1, now: 176 })
    );
    expect(stoodOn("weight-wheel").text).toBe("176 pounds");

    await turn("weight-wheel", 200);
    await pickTab("Kilograms");
    // 200 lbs is 90.72 kg, shown and confirmed as 91.
    expect(stoodOn("weight-wheel").now).toBe(91);

    await goBack();

    // Height, still mounted under weight, shows the units picked there.
    expect(tabSelected("Centimeters")).toBe(true);
    expect(stoodOn("height-wheel").now).toBe(178);
  });

  it("keeps kilograms and feet from ever being mixed", async () => {
    await toAge("male");
    await press("Continue");
    await pickTab("Feet and inches");
    await press("Continue");
    await pickTab("Kilograms");
    await press("Continue");

    expect(draft()?.measurementSystem).toBe("metric");
    // Height was confirmed as 5 ft 10 in, then converted with the units.
    expect(confirmed()).toEqual(
      expect.objectContaining({ height: 177.8, weight: 80 })
    );
  });

  it("moves the starting values with a changed gender, but not a confirmed answer", async () => {
    await toAge("male");
    await press("Continue");
    await press("Continue");

    // Back to gender: height is confirmed at 178, weight isn't.
    await goBack();
    await goBack();
    await goBack();
    await fireEvent.press(screen.getByRole("radio", { name: "Female" }));
    await press("Continue");
    await press("Continue");

    expect(stoodOn("height-wheel").now).toBe(178);

    await press("Continue");

    expect(stoodOn("weight-wheel").now).toBe(65);
  });

  it("offers every whole height in feet and inches the Profile takes, and none it refuses", async () => {
    await toAge("male");
    await press("Continue");
    await pickTab("Feet and inches");

    expect(stoodOn("height-feet-wheel")).toEqual(
      expect.objectContaining({ max: 25, min: 0 })
    );
    expect(stoodOn("height-inches-wheel")).toEqual(
      expect.objectContaining({ max: 11, min: 0 })
    );
    expect(wheel("height-feet-wheel")).toHaveProp("accessibilityLabel", "Feet");
    expect(wheel("height-inches-wheel")).toHaveProp(
      "accessibilityLabel",
      "Inches"
    );

    await turn("height-inches-wheel", 0);
    await turn("height-feet-wheel", 0);
    // 0 ft 0 in is no height: the wheels stand on 1 inch.
    expect(draft()?.answers.height?.picked).toBe(1);
    expect(stoodOn("height-inches-wheel").now).toBe(1);

    await turn("height-inches-wheel", 6);
    await turn("height-feet-wheel", 25);
    // Past 25 ft 0 in is over 300 inches.
    expect(draft()?.answers.height?.picked).toBe(300);
    expect(stoodOn("height-inches-wheel").now).toBe(0);
    expect(stoodOn("height-feet-wheel").text).toBe("25 feet 0 inches");
  });
});

describe("height and weight on a US phone", () => {
  it("starts in feet and inches and pounds, saved as us", async () => {
    await toAge("female");
    await press("Continue");

    expect(tabSelected("Feet and inches")).toBe(true);
    expect(stoodOn("height-feet-wheel").text).toBe("5 feet 5 inches");

    await press("Continue");

    expect(tabSelected("Pounds")).toBe(true);
    expect(stoodOn("weight-wheel").now).toBe(143);

    await press("Continue");

    expect(draft()?.measurementSystem).toBe("us");
    expect(confirmed()).toEqual(
      expect.objectContaining({ height: 65, weight: 143 })
    );
  });

  it("starts on 5 ft 10 in and 176 lbs for men", async () => {
    await toAge("male");
    await press("Continue");
    expect(stoodOn("height-feet-wheel").text).toBe("5 feet 10 inches");

    await press("Continue");
    expect(stoodOn("weight-wheel").text).toBe("176 pounds");
  });
});

describe("height and weight on a UK phone", () => {
  beforeEach(() => {
    setDeviceLanguages(["en-GB"]);
  });

  it("starts in feet and inches, saved as uk, and stays uk after a switch", async () => {
    await toAge("male");
    await press("Continue");

    expect(tabSelected("Feet and inches")).toBe(true);

    await pickTab("Centimeters");
    expect(draft()?.measurementSystem).toBe("metric");

    await pickTab("Feet and inches");
    await press("Continue");
    await press("Continue");

    expect(draft()?.measurementSystem).toBe("uk");
    expect(confirmed()).toEqual(
      expect.objectContaining({ height: 70, weight: 176 })
    );
  });
});

describe("going on", () => {
  it("goes on from height through a restart, with what was picked", async () => {
    setDeviceLanguages(["en-DE"]);
    await toAge("male");
    await press("Continue");
    await turn("height-wheel", 190);

    await launch();
    await press("Get started");

    expect(openScreens().slice(-2)).toEqual([AGE, HEIGHT]);
    expect(stoodOn("height-wheel").now).toBe(190);
  });

  it("sends each question's own screen event, with no answer in it", async () => {
    await toAge("male");
    const before = sentAnalytics.screens().length;
    await turn("age-wheel", 33);
    await press("Continue");
    await press("Continue");
    await press("Continue");

    expect(sentAnalytics.screens().slice(before)).toEqual([
      "/start/height",
      "/start/weight",
      "/start/account",
    ]);
    expect(
      JSON.stringify([sentAnalytics.screens(), sentAnalytics.events()])
    ).not.toMatch(/\b33\b|\b176\b|\b70\b/u);
  });
});

describe("in Ukrainian", () => {
  it("starts in feet and inches on a US phone, read in Ukrainian", async () => {
    setDeviceLanguages(["uk-US"]);
    await toAge("female", "Почати");
    await press("Продовжити");

    expect(tabSelected("Фути й дюйми")).toBe(true);
    expect(stoodOn("height-feet-wheel").text).toBe("5 футів 5 дюймів");
    expect(wheel("height-feet-wheel")).toHaveProp("accessibilityLabel", "Фути");

    await press("Продовжити");

    expect(stoodOn("weight-wheel").text).toBe("143 фунти");

    await press("Продовжити");

    expect(draft()?.measurementSystem).toBe("us");
  });

  it("reads the questions, the units and the wheels' values", async () => {
    setDeviceLanguages(["uk-UA"]);
    await toAge("male", "Почати");

    expect(
      screen.getByRole("heading", { name: "Скільки вам років?" })
    ).toBeTruthy();
    expect(stoodOn("age-wheel").text).toBe("28 років");

    await press("Продовжити");

    expect(
      screen.getByRole("heading", { name: "Який у вас зріст?" })
    ).toBeTruthy();
    expect(tabSelected("Сантиметри")).toBe(true);
    expect(stoodOn("height-wheel").text).toBe("178 сантиметрів");

    await pickTab("Фути й дюйми");
    expect(stoodOn("height-feet-wheel").text).toBe("5 футів 10 дюймів");

    await press("Продовжити");

    expect(
      screen.getByRole("heading", { name: "Яка ваша вага?" })
    ).toBeTruthy();
    expect(tabSelected("Фунти")).toBe(true);
    expect(stoodOn("weight-wheel").text).toBe("176 фунтів");
  });
});
