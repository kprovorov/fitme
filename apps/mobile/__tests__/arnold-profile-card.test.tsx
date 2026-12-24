/**
 * Arnold's Profile card (ADR 0027, FIT-926): the real Arnold screen over the
 * fake Arnold, whose turn calls `show_profile`, and the fake Public API's
 * Profile. The card shows the Profile as it is now, in its four states, in
 * metric and US units, each value read with its unit spelled out; a tap opens
 * Edit Profile.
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
import type { QueryClient } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  userEvent,
  waitFor,
  within,
} from "@testing-library/react-native";
import type { ReactNode } from "react";

import ArnoldScreen from "~/app/(tabs)/arnold/index";
import { ARNOLD_BUBBLE } from "~/components/chat";
import {
  ARNOLD_CARD_FAILED,
  ARNOLD_CARD_GONE,
  ARNOLD_CARD_LOADING,
} from "~/components/chat/cards/card-shell";
import { ARNOLD_CARDS } from "~/components/chat/cards/lookup";
import { PROFILE_CARD } from "~/components/chat/cards/profile-card-result";
import { storage } from "~/lib/mmkv";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { FAKE_ARNOLD_REPLY, fakeArnold } from "~/test-utils/fake-arnold";
import type { FakeToolCall } from "~/test-utils/fake-arnold";
import {
  backend,
  FAKE_USER_ID,
  FAKE_PUBLIC_API_URL,
  fakePublicApi,
} from "~/test-utils/fake-public-api";
import { InAppLanguage } from "~/test-utils/in-app-language";
import type * as InMemoryFileSystem from "~/test-utils/in-memory-file-system";
import { createTestQueryClient, settle } from "~/test-utils/query-client";
import { pushedRoutes, resetStubRouter } from "~/test-utils/router-stub";

jest.mock("react-native-keyboard-controller", () =>
  jest.requireActual("react-native-keyboard-controller/jest")
);

jest.mock("react-native-worklets", () =>
  jest.requireActual("react-native-worklets/lib/module/mock")
);

// Animations as plain views and values: the screen's layout isn't under test.
jest.mock("react-native-reanimated", () =>
  jest.requireActual("~/test-utils/reanimated-stub")
);

jest.mock("react-native-gesture-handler", () =>
  jest.requireActual("~/test-utils/gesture-handler-stub")
);

// The list renders its rows without layout.
jest.mock("@legendapp/list/react-native", () => {
  const { View } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return {
    LegendList: <T,>({
      data,
      keyExtractor,
      ListFooterComponent,
      renderItem,
    }: {
      data: readonly T[];
      keyExtractor: (item: T) => string;
      ListFooterComponent: ReactNode;
      renderItem: (info: { item: T }) => ReactNode;
    }) => (
      <View>
        {data.map((item) => (
          <View key={keyExtractor(item)}>{renderItem({ item })}</View>
        ))}
        {ListFooterComponent}
      </View>
    ),
  };
});

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));

jest.mock("~/components/touchable-glass", () => {
  const { Pressable } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return { TouchableGlass: Pressable };
});

jest.mock("~/components/markdown", () => {
  const { Text: RNText } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return {
    ChatMarkdown: ({ children }: { children: string }) => (
      <RNText>{children}</RNText>
    ),
  };
});

jest.mock("~/components/symbol-image", () => ({ SymbolImage: () => null }));

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

jest.mock("@clerk/expo", () => ({
  useUser: () => ({ user: { id: "user_arnold_profile_card" } }),
}));

jest.mock("~/lib/clerk", () => ({
  getCurrentUserId: jest.requireActual<
    typeof import("~/test-utils/signed-in-user")
  >("~/test-utils/signed-in-user").getCurrentUserId,
  getClerk: () => ({
    session: { getToken: () => Promise.resolve("fake-arnold-token") },
  }),
}));

jest.mock("~/lib/arnold-attachment-picker", () => ({
  pickLibraryPhotos: jest.fn(),
  readAttachmentDataUrl: jest.fn(),
  takePhoto: jest.fn(),
}));

jest.mock(
  "expo-file-system",
  () =>
    jest.requireActual<typeof InMemoryFileSystem>(
      "~/test-utils/in-memory-file-system"
    ).fileSystemModule
);

const { fileSystem } = jest.requireActual<typeof InMemoryFileSystem>(
  "~/test-utils/in-memory-file-system"
);

jest.mock("expo-router/react-navigation", () => ({ useHeaderHeight: () => 0 }));

jest.mock("~/hooks/revenueCat", () => ({
  useIsProQuery: () => ({ data: true, isPending: false }),
}));

jest.mock("~/hooks/arnold-model", () => ({
  useSelectedArnoldModel: () => ({ model: undefined }),
}));

jest.mock("react-native-purchases-ui", () => ({
  __esModule: true,
  default: { presentPaywall: jest.fn() },
}));

jest.mock("expo-haptics", () => ({
  ImpactFeedbackStyle: { Light: "light" },
  impactAsync: jest.fn(),
}));

jest.mock("expo-router", () => {
  const stub = jest.requireActual<typeof import("~/test-utils/router-stub")>(
    "~/test-utils/router-stub"
  );

  return {
    Link: stub.LinkStub,
    Stack: { Screen: () => null },
    usePreventRemove: () => undefined,
    useLocalSearchParams: () => stub.useStubParams({}),
    useRouter: () => ({ ...stub.stubRouter, setParams: jest.fn() }),
  };
});

// Each test runs a whole turn through the real eve runtime.
jest.setTimeout(30_000);

const showProfile: FakeToolCall = {
  input: {},
  name: "show_profile",
  output: {},
};

const { EXPO_PUBLIC_API_URL } = process.env;

let queryClient: QueryClient;

const mount = async (client = createTestQueryClient()) => {
  queryClient = client;
  await render(
    <QueryClientProvider client={queryClient}>
      <InAppLanguage>
        <ArnoldScreen />
      </InAppLanguage>
    </QueryClientProvider>
  );
  await settle(queryClient);
};

beforeEach(() => {
  storage.clearAll();
  fileSystem.reset();
  resetStubRouter();
  fakeArnold.install();
  process.env.EXPO_PUBLIC_ARNOLD_URL = fakeArnold.baseUrl;
  process.env.EXPO_PUBLIC_API_URL = FAKE_PUBLIC_API_URL;
  backend.reset();
});

afterEach(() => {
  process.env.EXPO_PUBLIC_API_URL = EXPO_PUBLIC_API_URL;
});

describe.each([
  {
    age: "34 y.o.",
    composer: "Message Arnold",
    device: "en-US",
    emptyLabel:
      "Profile, Age, Not Set, Height, Not Set, Weight, Not Set, Units, Metric",
    failed: "Couldn't load your Profile",
    gone: "Your Profile isn't available anymore.",
    hint: "Opens Edit Profile",
    loading: "Loading your Profile",
    metric: "Metric",
    metricLabel:
      "Profile, Age, 34 y.o., Height, 183 centimeters, Weight, 82.5 kilograms, Units, Metric",
    metricWeight: "82.5 kg",
    name: "English",
    notSet: "Not Set",
    partialLabel:
      "Profile, Age, 34 y.o., Height, Not Set, Weight, 180 pounds, Units, US",
    rateLimited: "Too many requests: please try again in 30 s.",
    send: "Send message",
    title: "Profile",
    tryAgain: "Try Again",
    us: "US",
    usLabel:
      "Profile, Age, 34 y.o., Height, 71 inches, Weight, 180 pounds, Units, US",
    usWeight: "180 lbs",
  },
  {
    age: "34 роки",
    composer: "Повідомлення для Arnold",
    device: "uk-UA",
    emptyLabel:
      "Профіль, Вік, Не вказано, Зріст, Не вказано, Вага, Не вказано, Одиниці, Метрична",
    failed: "Не вдалося завантажити профіль",
    gone: "Ваш профіль більше недоступний.",
    hint: "Відкриває редагування профілю",
    loading: "Завантаження профілю",
    metric: "Метрична",
    metricLabel:
      "Профіль, Вік, 34 роки, Зріст, 183 сантиметри, Вага, 82,5 кілограма, Одиниці, Метрична",
    metricWeight: "82,5 кг",
    name: "Ukrainian",
    notSet: "Не вказано",
    partialLabel:
      "Профіль, Вік, 34 роки, Зріст, Не вказано, Вага, 180 фунтів, Одиниці, США",
    rateLimited: "Забагато запитів: спробуйте ще раз через 30 с.",
    send: "Надіслати повідомлення",
    title: "Профіль",
    tryAgain: "Спробувати ще раз",
    us: "США",
    usLabel:
      "Профіль, Вік, 34 роки, Зріст, 71 дюйм, Вага, 180 фунтів, Одиниці, США",
    usWeight: "180 фунт",
  },
])("the Profile card in $name", (copy) => {
  beforeEach(() => {
    setDeviceLanguages([copy.device]);
  });

  /** Sends a message with Arnold's turn calling `show_profile`, and waits for his answer. */
  const ask = async ({ settles = true }: { settles?: boolean } = {}) => {
    fakeArnold.callToolsNextTurn([showProfile]);
    const user = userEvent.setup();
    await user.type(
      screen.getByPlaceholderText(copy.composer),
      "What do you have on file for me?"
    );
    await user.press(screen.getByLabelText(copy.send));
    await waitFor(() => {
      expect(screen.queryAllByText(FAKE_ARNOLD_REPLY).length).toBeGreaterThan(
        0
      );
    });

    if (settles) {
      await settle(queryClient);
    }
  };

  const seedMetric = () => {
    backend.seedProfile(FAKE_USER_ID, { age: 34, height: 183, weight: 82.5 });
  };

  it("announces itself in every send", async () => {
    seedMetric();
    await mount();
    await ask();

    expect(fakeArnold.sent.at(-1)?.clientContext).toMatchObject({
      cards: expect.arrayContaining(["profile"]),
    });
  });

  it("shows a metric Profile outside Arnold's bubble, opening Edit Profile", async () => {
    seedMetric();
    await mount();
    await ask();

    const card = within(screen.getByTestId(ARNOLD_CARDS)).getByTestId(
      PROFILE_CARD
    );

    expect(within(card).getByText(copy.title)).toBeTruthy();
    expect(within(card).getByText(copy.age)).toBeTruthy();
    expect(within(card).getByText(copy.metric)).toBeTruthy();
    expect(within(card).getByText(copy.metricWeight)).toBeTruthy();
    // One button, the card itself: no other action.
    expect(within(card).queryAllByRole("button")).toHaveLength(0);
    expect(card.props.accessibilityRole).toBe("button");
    expect(card.props.accessibilityLabel).toBe(copy.metricLabel);
    expect(card.props.accessibilityHint).toBe(copy.hint);
    // The label holds the User's numbers: Sentry's breadcrumbs take this instead.
    expect(card.props["sentry-label"]).toBe("arnold-profile-card");

    for (const bubble of screen.getAllByTestId(ARNOLD_BUBBLE)) {
      expect(within(bubble).queryByTestId(PROFILE_CARD)).toBeNull();
    }

    await fireEvent.press(card);

    expect(pushedRoutes().map(({ pathname }) => pathname)).toEqual([
      "/edit-profile",
    ]);
  });

  it("shows a US Profile in feet and inches and pounds", async () => {
    backend.seedProfile(FAKE_USER_ID, {
      age: 34,
      height: 71,
      measurement_system: "us",
      weight: 180,
    });
    await mount();
    await ask();

    const card = screen.getByTestId(PROFILE_CARD);

    expect(within(card).getByText("5′ 11″")).toBeTruthy();
    expect(within(card).getByText(copy.usWeight)).toBeTruthy();
    expect(within(card).getByText(copy.us)).toBeTruthy();
    expect(card.props.accessibilityLabel).toBe(copy.usLabel);
  });

  it("shows Not Set for every answer of a Profile saved without them", async () => {
    backend.seedProfile(FAKE_USER_ID, {
      age: null,
      gender: null,
      height: null,
      weight: null,
    });
    await mount();
    await ask();

    const card = screen.getByTestId(PROFILE_CARD);

    expect(within(card).getAllByText(copy.notSet)).toHaveLength(3);
    expect(within(card).getByText(copy.metric)).toBeTruthy();

    for (const text of ["null", "NaN", "0"]) {
      expect(within(card).queryByText(text, { exact: false })).toBeNull();
    }

    expect(card.props.accessibilityLabel).toBe(copy.emptyLabel);
  });

  it("shows the answers given and Not Set for the rest", async () => {
    backend.seedProfile(FAKE_USER_ID, {
      age: 34,
      height: null,
      measurement_system: "us",
      weight: 180,
    });
    await mount();
    await ask();

    const card = screen.getByTestId(PROFILE_CARD);

    expect(within(card).getByText(copy.age)).toBeTruthy();
    expect(within(card).getByText(copy.usWeight)).toBeTruthy();
    expect(within(card).getAllByText(copy.notSet)).toHaveLength(1);
    expect(card.props.accessibilityLabel).toBe(copy.partialLabel);
  });

  it("shows its skeleton while the Profile loads", async () => {
    seedMetric();
    const release = fakePublicApi.pause("GET /v1/profile");
    await mount();
    await ask({ settles: false });

    await waitFor(() => {
      expect(screen.getByTestId(ARNOLD_CARD_LOADING)).toBeTruthy();
    });

    const skeleton = screen.getByTestId(ARNOLD_CARD_LOADING);

    expect(skeleton.props.accessibilityRole).toBe("progressbar");
    expect(skeleton.props.accessibilityLabel).toBe(copy.loading);

    release();
    await settle(queryClient);

    expect(screen.queryByTestId(ARNOLD_CARD_LOADING)).toBeNull();
    expect(screen.getByTestId(PROFILE_CARD)).toBeTruthy();
  });

  it("says a Profile that isn't there is gone, with nothing to open", async () => {
    await mount();
    await ask();

    expect(screen.getByTestId(ARNOLD_CARD_GONE)).toBeTruthy();
    expect(screen.getByText(copy.gone)).toBeTruthy();
    expect(screen.queryByTestId(PROFILE_CARD)).toBeNull();
  });

  it("fails with Try Again, which reads it again", async () => {
    seedMetric();
    fakePublicApi.failNext("GET /v1/profile", { status: 503 });
    await mount();
    await ask();

    const failed = screen.getByTestId(ARNOLD_CARD_FAILED);

    expect(within(failed).getByText(copy.failed)).toBeTruthy();

    await fireEvent.press(within(failed).getByText(copy.tryAgain));
    await settle(queryClient);

    expect(screen.queryByTestId(ARNOLD_CARD_FAILED)).toBeNull();
    expect(screen.getByTestId(PROFILE_CARD)).toBeTruthy();
  });

  it("gives a 429's wait, holding Try Again back", async () => {
    seedMetric();
    fakePublicApi.failNext("GET /v1/profile", { status: 429 });
    await mount();
    await ask();

    const failed = screen.getByTestId(ARNOLD_CARD_FAILED);

    expect(within(failed).getByText(copy.rateLimited)).toBeTruthy();
    expect(
      within(failed).getByRole("button", { name: copy.tryAgain })
    ).toBeDisabled();
  });

  it("shows the Profile as it is now in a reopened Conversation, after a new weight", async () => {
    seedMetric();
    await mount();
    await ask();

    expect(
      within(screen.getByTestId(PROFILE_CARD)).getByText(copy.metricWeight)
    ).toBeTruthy();

    await screen.unmount();

    const seeded = backend.profile(FAKE_USER_ID);

    if (seeded) {
      seeded.weight = 180;
      seeded.height = 71;
      seeded.measurement_system = "us";
    }

    // The same query client: the Profile read before is still in its cache.
    await mount(queryClient);

    await waitFor(() => {
      expect(screen.getByText(copy.usWeight)).toBeTruthy();
    });

    const card = screen.getByTestId(PROFILE_CARD);

    expect(within(card).getByText(copy.us)).toBeTruthy();
    expect(within(card).queryByText(copy.metricWeight)).toBeNull();
  });
});
