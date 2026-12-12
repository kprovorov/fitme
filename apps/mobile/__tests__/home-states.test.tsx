/**
 * The Workout tab's states with no active Plan to show: No Plans, Plans but
 * none active, the skeleton and the load error, in English and Ukrainian.
 * The real tab screen reads its Plans through the fake Public API, Pro
 * through the real `useIsProQuery` over the fake RevenueCat, and pushes onto
 * the router stub.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react-native";

import HomeScreen from "~/app/(tabs)/(home)/index";
import { THIS_WEEK_SECTION } from "~/components/home/this-week";
import { CREATE_PLAN_NAMING_STEP } from "~/lib/plan-draft";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import {
  backend,
  FAKE_USER_ID,
  fakePublicApi,
} from "~/test-utils/fake-public-api";
import { fakeRevenueCat } from "~/test-utils/fake-revenuecat";
import { InAppLanguage } from "~/test-utils/in-app-language";
import {
  createTestQueryClient,
  settle,
  until,
} from "~/test-utils/query-client";
import { pushedRoutes, resetStubRouter } from "~/test-utils/router-stub";

const mockPresentPaywall = jest.fn();

jest.mock("expo-router", () => {
  const stub = jest.requireActual<typeof import("~/test-utils/router-stub")>(
    "~/test-utils/router-stub"
  );

  return {
    Link: stub.LinkStub,
    Stack: { Screen: () => null },
    useNavigation: () => ({}),
    useRouter: () => stub.stubRouter,
  };
});

jest.mock("@clerk/expo", () => ({
  useUser: () => ({ isLoaded: true, user: { id: "user-1" } }),
}));

jest.mock(
  "react-native-purchases",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-revenuecat")>(
      "~/test-utils/fake-revenuecat"
    ).purchasesModule
);

jest.mock("react-native-purchases-ui", () => ({
  __esModule: true,
  default: { presentPaywall: () => mockPresentPaywall() },
}));

// The real Clerk SDK (reached through the Routine cards) opens a MessagePort
// at import that keeps Jest alive.
jest.mock("~/lib/clerk", () => {
  const userId = jest.requireActual<
    typeof import("~/test-utils/fake-public-api")
  >("~/test-utils/fake-public-api").FAKE_USER_ID;

  return {
    // The signed-in User, whom the Pro read names to RevenueCat.
    getClerk: () => ({ user: { id: userId } }),
    getCurrentUserId: () => userId,
  };
});

jest.mock("~/components/exercises/exercise-image", () => () => null);

jest.mock("~/components/symbol-image", () => ({ SymbolImage: () => null }));

jest.mock("~/components/ui/dropdown-menu", () =>
  jest.requireActual("~/test-utils/dropdown-menu-stub")
);

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

const ACTIVE_PLAN = "GET /v1/plans/active";
const LIST_PLANS = "GET /v1/plans";

/** Any text at all, for a View that should show none. */
const ANY_TEXT = /./u;

/** Each language's text the tab shows, from the catalogs. */
const TEXT = {
  "en-US": {
    askArnold: "Ask Arnold",
    byHand: "Build it yourself",
    checkConnection: "Check your connection and try again.",
    loadError: "Couldn't load your plan",
    loading: "Loading your plan",
    managePlans: "Manage Plans",
    noActiveMessage: "Activate one of your plans, or create a new one.",
    noActiveTitle: "No Active Plan",
    noPlansMessage: "Create your first workout plan to get started.",
    noPlansTitle: "No Plans Yet",
    rateLimited: "Too many requests: please try again in 12 s.",
    tryAgain: "Try Again",
  },
  "uk-UA": {
    askArnold: "Запитати Arnold",
    byHand: "Створити самостійно",
    checkConnection: "Перевірте з’єднання й спробуйте ще раз.",
    loadError: "Не вдалося завантажити план",
    loading: "Завантаження плану",
    managePlans: "Керувати планами",
    noActiveMessage: "Активуйте один зі своїх планів або створіть новий.",
    noActiveTitle: "Немає активного плану",
    noPlansMessage: "Створіть свій перший план тренувань, щоб почати.",
    noPlansTitle: "Планів ще немає",
    rateLimited: "Забагато запитів: спробуйте ще раз через 12 с.",
    tryAgain: "Спробувати ще раз",
  },
} as const;

type Language = keyof typeof TEXT;

const LANGUAGES = Object.keys(TEXT) as Language[];

let queryClient = createTestQueryClient();

const renderScreen = async (language: Language) => {
  queryClient = createTestQueryClient();
  setDeviceLanguages([language]);
  await render(
    <QueryClientProvider client={queryClient}>
      <InAppLanguage>
        <HomeScreen />
      </InAppLanguage>
    </QueryClientProvider>
  );
};

const mount = async (language: Language) => {
  await renderScreen(language);
  await settle(queryClient);
};

const seedStrength = (isActive: boolean) =>
  backend.seedPlan({
    id: "plan-1",
    is_active: isActive,
    name: "Strength",
    routines: [
      {
        exercises: [{ sets: 3, slug: "squat" }],
        id: "routine-legs",
        name: "Legs",
      },
    ],
  });

/** Where the button named `name` sits among the tab's buttons, top to bottom. */
const buttonIndex = (name: string) =>
  screen.getAllByRole("button").indexOf(screen.getByRole("button", { name }));

beforeEach(() => {
  mockPresentPaywall.mockClear();
  resetStubRouter();
  backend.reset();
  backend.seedProfile(FAKE_USER_ID);
});

describe.each(LANGUAGES)("the Workout tab's states (%s)", (language) => {
  const text = TEXT[language];

  describe("with no Plans", () => {
    it("says there are none, offers both ways to make one and hides This Week", async () => {
      await mount(language);

      expect(screen.getByText(text.noPlansTitle)).toBeTruthy();
      expect(screen.getByText(text.noPlansMessage)).toBeTruthy();
      expect(screen.getByRole("button", { name: text.byHand })).toBeTruthy();
      expect(screen.getByRole("button", { name: text.askArnold })).toBeTruthy();
      // Nothing to manage, and nothing of the old empty state.
      expect(
        screen.queryByRole("button", { name: text.managePlans })
      ).toBeNull();
      expect(screen.queryByText(text.noActiveTitle)).toBeNull();
      expect(screen.queryByTestId(THIS_WEEK_SECTION)).toBeNull();
    });

    it("opens Create Plan at its naming step from Build it yourself", async () => {
      await mount(language);

      await fireEvent.press(screen.getByRole("button", { name: text.byHand }));

      expect(pushedRoutes()).toEqual([
        expect.objectContaining({
          params: { step: CREATE_PLAN_NAMING_STEP },
          pathname: "/plans/create",
        }),
      ]);
    });

    it("shows a free User the paywall from Ask Arnold", async () => {
      await mount(language);

      await fireEvent.press(
        screen.getByRole("button", { name: text.askArnold })
      );

      expect(mockPresentPaywall).toHaveBeenCalledTimes(1);
      expect(pushedRoutes()).toEqual([]);
    });

    it("opens the planner from Ask Arnold for a Pro User", async () => {
      fakeRevenueCat.setPro("renewing");
      await mount(language);

      await fireEvent.press(
        screen.getByRole("button", { name: text.askArnold })
      );

      expect(mockPresentPaywall).not.toHaveBeenCalled();
      expect(pushedRoutes().map((route) => route.pathname)).toEqual([
        "/planner",
      ]);
    });
  });

  describe("with Plans but none active", () => {
    it("asks to activate one, with Manage Plans above both tiles, and hides This Week", async () => {
      seedStrength(false);
      await mount(language);

      expect(screen.getByText(text.noActiveTitle)).toBeTruthy();
      expect(screen.getByText(text.noActiveMessage)).toBeTruthy();
      expect(screen.queryByText(text.noPlansTitle)).toBeNull();
      expect(screen.queryByTestId(THIS_WEEK_SECTION)).toBeNull();
      expect(screen.queryByTestId("routine-carousel")).toBeNull();

      expect(buttonIndex(text.managePlans)).toBeLessThan(
        buttonIndex(text.byHand)
      );
      expect(buttonIndex(text.byHand)).toBeLessThan(
        buttonIndex(text.askArnold)
      );
    });

    it("opens My Plans from Manage Plans", async () => {
      seedStrength(false);
      await mount(language);

      await fireEvent.press(
        screen.getByRole("button", { name: text.managePlans })
      );

      expect(pushedRoutes().map((route) => route.pathname)).toEqual(["/plans"]);
    });

    it("shows a free User the paywall from Ask Arnold", async () => {
      seedStrength(false);
      await mount(language);

      await fireEvent.press(
        screen.getByRole("button", { name: text.askArnold })
      );

      expect(mockPresentPaywall).toHaveBeenCalledTimes(1);
    });
  });

  it("shows the skeleton as one loading element while the Plans load", async () => {
    seedStrength(true);
    const resume = fakePublicApi.pause(ACTIVE_PLAN);
    await renderScreen(language);
    await until(() => fakePublicApi.count(LIST_PLANS) === 1);

    const skeleton = screen.getByLabelText(text.loading);

    expect(skeleton.props.accessibilityRole).toBe("progressbar");
    expect(skeleton.props.accessible).toBe(true);
    // Grey shapes only: no text and nothing inside it to focus or press.
    expect(within(skeleton).queryByText(ANY_TEXT)).toBeNull();
    expect(within(skeleton).queryAllByRole("button")).toEqual([]);
    expect(screen.queryByText(text.noPlansTitle)).toBeNull();
    expect(screen.queryByText(text.loadError)).toBeNull();

    resume();
    await settle(queryClient);

    expect(screen.queryByLabelText(text.loading)).toBeNull();
    expect(screen.getByText("Legs")).toBeTruthy();
  });

  it("says the Plan couldn't load, and Try Again reads it again", async () => {
    seedStrength(true);
    fakePublicApi.failNext(ACTIVE_PLAN, { status: 500 });
    await mount(language);

    expect(screen.getByText(text.loadError)).toBeTruthy();
    expect(screen.getByText(text.checkConnection)).toBeTruthy();
    expect(screen.queryByText(text.noPlansTitle)).toBeNull();
    expect(screen.queryByTestId(THIS_WEEK_SECTION)).toBeNull();

    await fireEvent.press(screen.getByRole("button", { name: text.tryAgain }));
    await settle(queryClient);

    expect(fakePublicApi.count(ACTIVE_PLAN)).toBe(2);
    expect(screen.queryByText(text.loadError)).toBeNull();
    expect(screen.getByText("Legs")).toBeTruthy();
  });

  it("gives the wait for a rate-limited read", async () => {
    fakePublicApi.failNext(LIST_PLANS, { retryAfterSeconds: 12, status: 429 });
    await mount(language);

    expect(screen.getByText(text.loadError)).toBeTruthy();
    expect(screen.getByText(text.rateLimited)).toBeTruthy();
    expect(screen.queryByText(text.checkConnection)).toBeNull();
    expect(screen.getByRole("button", { name: text.tryAgain })).toBeTruthy();
  });
});
