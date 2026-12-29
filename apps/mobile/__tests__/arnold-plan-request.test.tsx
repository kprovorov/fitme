/**
 * A request handed to Arnold right after a purchase (FIT-1321): it goes out
 * once, and whatever stops it, Arnold refusing for no Pro, his Pro check
 * unavailable, a lost connection or the app still reading the User as free,
 * shows "Couldn't start your plan" with Try Again and never a paywall. The
 * request is kept, through Try Again tapped twice and the tab left and opened
 * again, until Arnold takes it; nobody else ever sees it. The real screen
 * and the real Pro read over the fake Arnold and the fake RevenueCat
 * customer, in English and Ukrainian.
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
  render,
  screen,
  userEvent,
  waitFor,
} from "@testing-library/react-native";
import type { ReactNode } from "react";

import ArnoldScreen from "~/app/(tabs)/arnold/index";
import { Toaster } from "~/components/ui/toast";
import {
  clearArnoldAttachments,
  setConversationAttachmentCount,
} from "~/hooks/arnold-attachments";
import {
  arnoldRequestRoute,
  clearArnoldRequests,
  keepArnoldRequest,
} from "~/hooks/arnold-request";
import { storage } from "~/lib/mmkv";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { sentAnalytics } from "~/test-utils/fake-analytics";
import { FAKE_ARNOLD_REPLY, fakeArnold } from "~/test-utils/fake-arnold";
import { FAKE_PUBLIC_API_URL } from "~/test-utils/fake-public-api";
import { fakeRevenueCat } from "~/test-utils/fake-revenuecat";
import { InAppLanguage } from "~/test-utils/in-app-language";
import type * as InMemoryFileSystem from "~/test-utils/in-memory-file-system";
import { createTestQueryClient, settle } from "~/test-utils/query-client";
import { resetStubRouter } from "~/test-utils/router-stub";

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

// The toasts' root view only: the real module's native bindings fail
// against Reanimated mocked as plain values.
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

jest.mock("~/components/chat/workout-plan-card", () => ({
  WorkoutPlanCard: () => null,
}));

jest.mock("~/components/markdown", () => {
  const { Text } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return {
    ChatMarkdown: ({ children }: { children: string }) => (
      <Text>{children}</Text>
    ),
  };
});

jest.mock("~/components/symbol-image", () => ({ SymbolImage: () => null }));

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

// The title's model menu is a SwiftUI `Menu`, which can't mount under Jest.
jest.mock("~/components/ui/dropdown-menu", () =>
  jest.requireActual("~/test-utils/dropdown-menu-stub")
);

jest.mock("@clerk/expo", () => ({
  useUser: () => ({ user: { id: "user_test" } }),
}));

// The signed-in Clerk User (`FAKE_USER_ID`), whom the Pro read names to
// RevenueCat.
jest.mock("~/lib/clerk", () => ({
  getClerk: () => ({
    session: { getToken: () => Promise.resolve("fake-arnold-token") },
    user: { id: "user_test" },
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

// The real Pro read, over the fake RevenueCat customer.
jest.mock(
  "react-native-purchases",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-revenuecat")>(
      "~/test-utils/fake-revenuecat"
    ).purchasesModule
);

const mockPresentPaywall = jest.fn();

jest.mock("react-native-purchases-ui", () => ({
  __esModule: true,
  default: { presentPaywall: () => mockPresentPaywall() },
}));

jest.mock("expo-haptics", () => ({
  ImpactFeedbackStyle: { Light: "light" },
  impactAsync: jest.fn(),
}));

interface HeaderItem {
  accessibilityLabel?: string;
  disabled?: boolean;
  label: string;
  onPress?: () => void;
}

/**
 * The native header as the screen sets it: its `headerTitle` when it has
 * one, else its plain title, and every header item as a button named by its
 * spoken label (testID `header-items` holding them).
 */
/**
 * The Arnold route's params: a screen hands its request over here. The
 * router's `setParams` takes them off, as the real one does, so a screen
 * mounted again doesn't find the request a second time.
 */
const mockParams: {
  current: {
    afterPurchase?: string;
    handOver?: string;
    initialMessage?: string;
  };
} = { current: {} };

jest.mock("expo-router", () => {
  const {
    Pressable,
    Text: RNText,
    View,
  } = jest.requireActual<typeof import("react-native")>("react-native");

  const stub = jest.requireActual<typeof import("~/test-utils/router-stub")>(
    "~/test-utils/router-stub"
  );

  return {
    Link: stub.LinkStub,
    Stack: {
      Screen: ({
        options,
      }: {
        options: {
          headerTitle?: () => ReactNode;
          title: string;
          unstable_headerLeftItems?: () => HeaderItem[];
          unstable_headerRightItems?: () => HeaderItem[];
        };
      }) => (
        <View>
          {/* Called as the native header calls it: a plain function. */}
          {options.headerTitle ? (
            options.headerTitle()
          ) : (
            <RNText>{options.title}</RNText>
          )}
          <View testID="header-items">
            {[
              ...(options.unstable_headerLeftItems?.() ?? []),
              ...(options.unstable_headerRightItems?.() ?? []),
            ].map((item) => (
              <Pressable
                accessibilityLabel={item.accessibilityLabel ?? item.label}
                accessibilityRole="button"
                disabled={item.disabled}
                key={item.label}
                onPress={item.onPress}
              />
            ))}
          </View>
        </View>
      ),
    },
    usePreventRemove: () => undefined,
    useLocalSearchParams: () => stub.useStubParams(mockParams.current),
    useRouter: () => ({
      ...stub.stubRouter,
      setParams: (params: Record<string, string | undefined>) => {
        mockParams.current = Object.fromEntries(
          Object.entries({ ...mockParams.current, ...params }).filter(
            ([, value]) => value !== undefined
          )
        );
      },
    }),
  };
});

// Each test that sends runs a whole turn through the real eve runtime.
jest.setTimeout(30_000);

const { EXPO_PUBLIC_API_URL } = process.env;

let queryClient: QueryClient;

const MESSAGE_SENT = { name: "Arnold Message Sent", properties: undefined };

/** What onboarding's paywall hands over once the User has subscribed. */
const REQUEST = "Build me a plan: goal Build muscle, 3 days a week";

/** Renders the screen; `screen.unmount()` takes it away (the tab left). */
const mount = async () => {
  queryClient = createTestQueryClient();
  await render(
    <QueryClientProvider client={queryClient}>
      <InAppLanguage>
        <ArnoldScreen />
        <Toaster />
      </InAppLanguage>
    </QueryClientProvider>
  );
  await settle(queryClient);
};

/** The screen opened with the request, as `arnoldRequestRoute` hands it. */
const mountWithRequest = async () => {
  mockParams.current = arnoldRequestRoute(REQUEST, {
    afterPurchase: true,
  }).params;

  await mount();
};

beforeEach(() => {
  storage.clearAll();
  fileSystem.reset();
  resetStubRouter();
  fakeArnold.install();
  process.env.EXPO_PUBLIC_ARNOLD_URL = fakeArnold.baseUrl;
  process.env.EXPO_PUBLIC_API_URL = FAKE_PUBLIC_API_URL;
  clearArnoldAttachments();
  setConversationAttachmentCount(0);
  clearArnoldRequests();
  mockPresentPaywall.mockClear();
  mockParams.current = {};
});

afterEach(() => {
  process.env.EXPO_PUBLIC_API_URL = EXPO_PUBLIC_API_URL;
});

describe.each([
  {
    composer: "Message Arnold",
    description: "Your answers are kept. Try again in a moment.",
    device: "en-US",
    name: "English",
    send: "Send message",
    title: "Couldn’t start your plan",
    tryAgain: "Try Again",
  },
  {
    composer: "Повідомлення для Arnold",
    description: "Ваші відповіді збережено. Спробуйте ще раз за мить.",
    device: "uk-UA",
    name: "Ukrainian",
    send: "Надіслати повідомлення",
    title: "Не вдалося почати складати план",
    tryAgain: "Спробувати ще раз",
  },
])("a request after a purchase in $name", (copy) => {
  beforeEach(() => {
    setDeviceLanguages([copy.device]);
  });

  const sentTexts = () => fakeArnold.sent.map(({ text }) => text);

  const answered = async () => {
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);
  };

  const shownFailed = async () => {
    await waitFor(() => {
      expect(screen.getByText(copy.title)).toBeTruthy();
    });

    expect(screen.getByText(copy.description)).toBeTruthy();
  };

  const typeAndSend = async (text: string) => {
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText(copy.composer), text);
    await user.press(screen.getByLabelText(copy.send));
    await settle(queryClient);
  };

  const tryAgain = async () => {
    await userEvent
      .setup()
      .press(screen.getByRole("button", { name: copy.tryAgain }));
    await settle(queryClient);
  };

  it("sends it once for a Pro User", async () => {
    fakeRevenueCat.setPro("renewing");
    await mountWithRequest();
    await answered();

    expect(sentTexts()).toEqual([REQUEST]);
    expect(mockPresentPaywall).not.toHaveBeenCalled();
    expect(sentAnalytics.events()).toEqual([MESSAGE_SENT]);
    expect(screen.queryByText(copy.title)).toBeNull();
    expect(screen.getByPlaceholderText(copy.composer).props.value).toBe("");
  });

  it.each(["pro-required", "pro-check-unavailable", "network"] as const)(
    "keeps it behind Try Again when the send fails: %s",
    async (failure) => {
      fakeRevenueCat.setPro("renewing");
      fakeArnold.failNextSend(failure);
      await mountWithRequest();
      await shownFailed();

      expect(mockPresentPaywall).not.toHaveBeenCalled();
      expect(sentTexts()).toEqual([]);
      // Kept for Try Again, not handed to the composer.
      expect(screen.getByPlaceholderText(copy.composer).props.value).toBe("");

      await tryAgain();
      await answered();

      expect(sentTexts()).toEqual([REQUEST]);
      expect(mockPresentPaywall).not.toHaveBeenCalled();
      expect(screen.queryByText(copy.title)).toBeNull();
      expect(sentAnalytics.events()).toEqual([MESSAGE_SENT]);
    }
  );

  it("doesn't send it while the app still reads the User as free, and sends it on Try Again", async () => {
    await mountWithRequest();
    await shownFailed();

    expect(sentTexts()).toEqual([]);
    expect(mockPresentPaywall).not.toHaveBeenCalled();

    // The purchase reached Arnold, if not the app.
    await tryAgain();
    await answered();

    expect(sentTexts()).toEqual([REQUEST]);
    expect(mockPresentPaywall).not.toHaveBeenCalled();

    // Arnold let them through, so the app's still-free read doesn't put a
    // paywall in front of their next message either.
    await typeAndSend("Thanks");
    await waitFor(() => {
      expect(sentTexts()).toEqual([REQUEST, "Thanks"]);
    });

    expect(mockPresentPaywall).not.toHaveBeenCalled();
  });

  it("resumes Arnold's answer on a screen opened again while the app still reads free", async () => {
    await mountWithRequest();
    await shownFailed();

    const release = fakeArnold.holdNextToolCall(
      { name: "get_plans", output: [] },
      { narration: "Looking at your plans" }
    );

    await tryAgain();
    await waitFor(() => {
      expect(screen.getByText(/Looking at your plans/u)).toBeTruthy();
    });

    // The screen goes mid-answer, after Arnold took the request.
    await screen.unmount();
    release();

    await mount();
    await answered();

    expect(sentTexts()).toEqual([REQUEST]);
    expect(screen.queryByText(copy.title)).toBeNull();
    expect(mockPresentPaywall).not.toHaveBeenCalled();
  });

  it("keeps it when another message goes out after it failed", async () => {
    fakeRevenueCat.setPro("renewing");
    fakeArnold.failNextSend("network");
    await mountWithRequest();
    await shownFailed();
    await typeAndSend("Hi");
    await answered();

    expect(sentTexts()).toEqual(["Hi"]);
    // That message's echo isn't the kept request's.
    expect(screen.getByText(copy.title)).toBeTruthy();

    await tryAgain();
    await waitFor(() => {
      expect(sentTexts()).toEqual(["Hi", REQUEST]);
    });
    await settle(queryClient);

    expect(screen.queryByText(copy.title)).toBeNull();
  });

  it("sends it once when the app learns of the purchase after Try Again", async () => {
    await mountWithRequest();
    await shownFailed();

    // RevenueCat has the purchase now; the app's read follows once Arnold
    // has answered, which moves the screen onto a Pro runtime.
    fakeRevenueCat.setPro("renewing");
    await tryAgain();
    await answered();

    expect(sentTexts()).toEqual([REQUEST]);
    expect(screen.queryByText(copy.title)).toBeNull();
    expect(mockPresentPaywall).not.toHaveBeenCalled();
  });

  it("sends it once however often Try Again is tapped", async () => {
    fakeRevenueCat.setPro("renewing");
    fakeArnold.failNextSend("pro-required");
    await mountWithRequest();
    await shownFailed();

    const user = userEvent.setup();
    const button = screen.getByRole("button", { name: copy.tryAgain });
    await user.press(button);
    await user.press(button);
    await settle(queryClient);
    await answered();

    expect(sentTexts()).toEqual([REQUEST]);
  });

  it("keeps it through the tab left and opened again", async () => {
    fakeRevenueCat.setPro("renewing");
    fakeArnold.failNextSend("network");
    await mountWithRequest();
    await shownFailed();
    await screen.unmount();

    await mount();
    await shownFailed();
    await tryAgain();
    await answered();

    expect(sentTexts()).toEqual([REQUEST]);
  });

  it("forgets it once a screen opened again sees Arnold took it after the first went", async () => {
    fakeRevenueCat.setPro("renewing");
    // A Conversation already under way, so the request goes into its session.
    await mount();
    await typeAndSend("Hi");
    await answered();
    await screen.unmount();

    const release = fakeArnold.holdNextSend();
    await mountWithRequest();
    // The screen goes while the request is still on its way to Arnold.
    await screen.unmount();
    release();

    await mount();
    await waitFor(() => {
      expect(sentTexts()).toEqual(["Hi", REQUEST]);
    });
    await waitFor(() => {
      expect(screen.getAllByText(FAKE_ARNOLD_REPLY)).toHaveLength(2);
    });
    await settle(queryClient);

    expect(screen.queryByText(copy.title)).toBeNull();
    expect(screen.queryByRole("button", { name: copy.tryAgain })).toBeNull();
  });

  it("never offers again a request Arnold has taken", async () => {
    fakeRevenueCat.setPro("renewing");
    await mountWithRequest();
    await answered();
    await screen.unmount();

    await mount();
    await answered();

    expect(sentTexts()).toEqual([REQUEST]);
    expect(screen.queryByText(copy.title)).toBeNull();
    expect(screen.queryByRole("button", { name: copy.tryAgain })).toBeNull();
  });

  it("sends the same request again when it's handed over again", async () => {
    fakeRevenueCat.setPro("renewing");
    await mountWithRequest();
    await answered();
    await screen.unmount();

    await mountWithRequest();
    await waitFor(() => {
      expect(sentTexts()).toEqual([REQUEST, REQUEST]);
    });
    await settle(queryClient);

    expect(mockPresentPaywall).not.toHaveBeenCalled();
    expect(screen.queryByText(copy.title)).toBeNull();
  });

  it("never shows another User's request", async () => {
    fakeRevenueCat.setPro("renewing");
    keepArnoldRequest("user_someone_else", REQUEST);
    await mount();

    expect(sentTexts()).toEqual([]);
    expect(screen.queryByText(copy.title)).toBeNull();
  });

  it("still opens the paywall for the plan form's request on Free", async () => {
    mockParams.current = arnoldRequestRoute(REQUEST).params;
    await mount();

    expect(mockPresentPaywall).toHaveBeenCalledTimes(1);
    expect(screen.getByPlaceholderText(copy.composer).props.value).toBe(
      REQUEST
    );
    expect(screen.queryByText(copy.title)).toBeNull();
    expect(sentTexts()).toEqual([]);
  });
});
