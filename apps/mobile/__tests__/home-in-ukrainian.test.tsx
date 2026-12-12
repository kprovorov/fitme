/**
 * The Home tab on a Ukrainian device: the real screen under the root layout's
 * language sync, reading its Plans through the fake Public API over the
 * in-memory backend (from `test-utils/`). The header is rendered as its title and plain buttons, the
 * Plan menu as the dropdown stand-in.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Pressable, Text } from "react-native";

import HomeScreen from "~/app/(tabs)/(home)/index";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import {
  backend,
  FAKE_USER_ID,
  fakePublicApi,
} from "~/test-utils/fake-public-api";
import { InAppLanguage } from "~/test-utils/in-app-language";
import { createTestQueryClient, settle } from "~/test-utils/query-client";

interface MockHeaderItem {
  label: string;
  onPress?: () => void;
}

interface MockHeaderOptions {
  title?: string;
  unstable_headerRightItems?: () => MockHeaderItem[];
}

// The header's title and items as buttons. Top-level (and `mock`-prefixed,
// so the factory may use it) because the React Compiler rewrites components
// declared inside a `jest.mock` factory.
const MockHeader = ({ options }: { options: MockHeaderOptions }) => (
  <>
    {options.title ? <Text>{options.title}</Text> : null}
    {(options.unstable_headerRightItems?.() ?? []).map((item) => (
      <Pressable key={item.label} onPress={item.onPress}>
        <Text>{item.label}</Text>
      </Pressable>
    ))}
  </>
);

const mockPush = jest.fn();

// The Create Plan tiles' paywall (no Plan active); its real module is ESM
// Jest can't load.
jest.mock("react-native-purchases-ui", () => ({
  __esModule: true,
  default: { presentPaywall: () => Promise.resolve() },
}));

jest.mock("expo-router", () => ({
  Link: ({ children }: { children: ReactNode }) => children,
  Stack: {
    Screen: (props: { options: MockHeaderOptions }) => (
      <MockHeader {...props} />
    ),
  },
  useNavigation: () => ({}),
  useRouter: () => ({
    back: jest.fn(),
    canGoBack: () => true,
    dismiss: jest.fn(),
    push: mockPush,
    replace: jest.fn(),
  }),
}));

jest.mock("@clerk/expo", () => ({
  useUser: () => ({ isLoaded: true, user: { id: "user-1" } }),
}));

jest.mock("react-native-purchases", () => ({
  __esModule: true,
  default: { invalidateCustomerInfoCache: () => Promise.resolve() },
}));

// The real Clerk SDK (reached through the Routine cards) opens a MessagePort
// at import that keeps Jest alive.
jest.mock("~/lib/clerk", () => ({
  getCurrentUserId: () =>
    jest.requireActual<typeof import("~/test-utils/fake-public-api")>(
      "~/test-utils/fake-public-api"
    ).FAKE_USER_ID,
}));

jest.mock("~/hooks/revenueCat", () => ({
  useIsProQuery: () => ({ data: false }),
}));

jest.mock("~/components/exercises/exercise-image", () => () => null);

jest.mock("~/components/symbol-image", () => ({ SymbolImage: () => null }));

jest.mock("~/components/ui/dropdown-menu", () =>
  jest.requireActual("~/test-utils/dropdown-menu-stub")
);

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

let queryClient = createTestQueryClient();

const mount = async () => {
  queryClient = createTestQueryClient();
  await render(
    <QueryClientProvider client={queryClient}>
      <InAppLanguage>
        <HomeScreen />
      </InAppLanguage>
    </QueryClientProvider>
  );
  await settle(queryClient);
};

// `common.rateLimited` for a 12 s wait.
const RATE_LIMITED_12 = "Забагато запитів: спробуйте ще раз через 12 с.";

/** `count` Exercises of 3 sets each, named after `prefix`. */
const exercises = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, index) => ({
    sets: 3,
    slug: `${prefix}-${index + 1}`,
  }));

beforeEach(() => {
  mockPush.mockClear();
  backend.reset();
  backend.seedProfile(FAKE_USER_ID);
  setDeviceLanguages(["uk-UA"]);
});

const seedActivePlan = () =>
  backend.seedPlan({
    id: "plan-1",
    is_active: true,
    name: "Сила",
    routines: [
      // `backend.seed({ id: "s1" })` opens a session of this Routine.
      { exercises: exercises("legs", 1), id: "routine-of-s1", name: "Ноги" },
      { exercises: exercises("push", 3), id: "routine-2", name: "Груди" },
      { exercises: exercises("pull", 5), id: "routine-3", name: "Спина" },
    ],
  });

describe("home in Ukrainian", () => {
  it("shows its tab title and the Plan actions behind the sliders button", async () => {
    seedActivePlan();
    await mount();

    // The tab's title and This Week's Workouts card read the same in
    // Ukrainian; the Routines heading has its own word.
    expect(screen.getAllByText("Тренування")).toHaveLength(2);
    const heading = screen.getByRole("heading", { name: "Комплекси" });
    // One word on one line, shrinking to fit at the largest text sizes
    // rather than breaking as `Комплек / си`.
    expect(heading.props.numberOfLines).toBe(1);
    expect(heading.props.adjustsFontSizeToFit).toBe(true);
    await fireEvent.press(
      screen.getByRole("button", { name: "Параметри плану" })
    );
    expect(
      screen.getByRole("menuitem", { name: "Керувати планами" })
    ).toBeTruthy();
    expect(
      screen.getByRole("menuitem", { name: "Створити план" })
    ).toBeTruthy();
  });

  it("shows the active Plan and each Routine card's count with its plural form", async () => {
    seedActivePlan();
    await mount();

    // The Plan header: its name, its badges (3 a week, a `few` form) and its
    // description, with no experience level as the old Plan card had.
    expect(screen.getByRole("heading", { name: "Сила" })).toBeTruthy();
    expect(screen.getByText("3 рази на тиждень")).toBeTruthy();
    expect(screen.getByText("Сила та результативність")).toBeTruthy();
    expect(screen.getByText("Спортзал")).toBeTruthy();
    expect(screen.getByText("About Сила")).toBeTruthy();
    expect(screen.queryByText("Середній рівень")).toBeNull();

    // Each card's count with its plural form and the Plan's duration.
    expect(screen.getByText("1 вправа")).toBeTruthy();
    expect(screen.getByText("3 вправи")).toBeTruthy();
    expect(screen.getByText("5 вправ")).toBeTruthy();
    expect(screen.getAllByText("60 хв")).toHaveLength(3);
    expect(screen.queryByText("Огляд")).toBeNull();
  });

  it("reads each card as one button with its details, then its Start", async () => {
    seedActivePlan();
    await mount();

    const legs = screen.getByRole("button", {
      name: "Ноги, 1 вправа, 60 хвилин",
    });

    expect(legs.props.accessibilityHint).toBe("Відкриває комплекс");
    expect(
      screen.getByRole("button", { name: "Спина, 5 вправ, 60 хвилин" })
    ).toBeTruthy();
    expect(screen.getAllByText("Почати")).toHaveLength(3);

    await fireEvent.press(legs);
    expect(mockPush).toHaveBeenCalledWith(
      "/plans/plan-1/routines/routine-of-s1"
    );
  });

  it("gives only the Next Routine the lime Start, the others outlined", async () => {
    seedActivePlan();
    await mount();

    expect(
      screen.getByRole("button", { name: "Почати: Ноги" }).props.variant
    ).toBe("default");
    expect(
      screen.getByRole("button", { name: "Почати: Груди" }).props.variant
    ).toBe("secondary");
    expect(
      screen.getByRole("button", { name: "Почати: Спина" }).props.variant
    ).toBe("secondary");
  });

  it("counts the Exercises past three thumbnails as +N", async () => {
    backend.seedPlan({
      id: "plan-1",
      is_active: true,
      name: "Сила",
      routines: [
        { exercises: exercises("full", 9), id: "routine-1", name: "Усе тіло" },
      ],
    });
    await mount();

    expect(screen.getByText("9 вправ")).toBeTruthy();
    expect(screen.getByText("+6")).toBeTruthy();
  });

  it("puts the open Workout Session's card first, reading Continue in lime", async () => {
    seedActivePlan();
    backend.seed({ exercises: [], id: "s1", routineId: "routine-3" });
    await mount();

    const cards = screen.getAllByTestId(/^routine-card-open-/u);
    expect(cards[0]?.props.accessibilityLabel).toBe(
      "Спина, 5 вправ, 60 хвилин"
    );
    expect(
      screen.getByRole("button", { name: "Продовжити: Спина" }).props.variant
    ).toBe("default");
    expect(
      screen.getByRole("button", { name: "Почати: Ноги" }).props.variant
    ).toBe("secondary");
    expect(screen.getByText("Продовжити")).toBeTruthy();
    expect(screen.getAllByText("Почати")).toHaveLength(2);
  });

  it("blocks the first card's Start while a Routine outside the Plan is in progress", async () => {
    seedActivePlan();
    backend.sessions.push({
      finished_at: null,
      id: "orphan",
      plan_id: null,
      started_at: "2026-10-29T09:00:00.000Z",
      routine_id: null,
      routineName: "Gone",
    });
    await mount();

    expect(
      screen.getByText("Спершу завершіть або відкиньте поточне тренування")
    ).toBeTruthy();
    expect(screen.getByText("Почати тренування")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Почати: Ноги" })).toBeNull();

    await fireEvent.press(
      screen.getByRole("button", { name: "Продовжити тренування" })
    );
    expect(mockPush).toHaveBeenCalledWith("/workout-sessions/orphan");
  });

  it("says the User is all set when the Plan has no Routines", async () => {
    backend.seedPlan({
      id: "plan-1",
      is_active: true,
      name: "Сила",
      routines: [],
    });
    await mount();

    expect(screen.getByText("Чудова робота! Усе готово!")).toBeTruthy();
  });

  it("asks the User to activate or create a Plan when none is active", async () => {
    backend.seedPlan({ id: "plan-1", name: "Сила", routines: [] });
    await mount();

    expect(screen.getByText("Немає активного плану")).toBeTruthy();
    expect(
      screen.getByText("Активуйте один зі своїх планів або створіть новий.")
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Створити самостійно" })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Керувати планами" })
    ).toBeTruthy();
  });

  it("says the Plans couldn't load, and loads them again on Try Again", async () => {
    seedActivePlan();
    fakePublicApi.failNext("GET /v1/plans/active", { status: 500 });
    await mount();

    expect(screen.getByText("Не вдалося завантажити план")).toBeTruthy();
    expect(
      screen.getByText("Перевірте з’єднання й спробуйте ще раз.")
    ).toBeTruthy();
    expect(screen.queryByText("Немає активного плану")).toBeNull();

    await fireEvent.press(
      screen.getByRole("button", { name: "Спробувати ще раз" })
    );
    await settle(queryClient);

    expect(screen.getByText("Ноги")).toBeTruthy();
  });

  it("gives the wait in Ukrainian when the Plans' read is rate limited", async () => {
    seedActivePlan();
    fakePublicApi.failNext("GET /v1/plans/active", {
      retryAfterSeconds: 12,
      status: 429,
    });
    await mount();

    expect(screen.getByText("Не вдалося завантажити план")).toBeTruthy();
    expect(screen.getByText(RATE_LIMITED_12)).toBeTruthy();
  });
});
