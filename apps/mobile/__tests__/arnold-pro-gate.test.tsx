/**
 * The Arnold screen's Pro gate and its composer after a send (FIT-939): a
 * Pro User never meets the paywall, also while RevenueCat doesn't know them
 * yet (a fresh install, right after sign-in) or their read is still on its
 * way; a free User does, with their text kept; and whatever is sent leaves
 * the composer empty, a refused try's text included. The real screen and
 * the real Pro read over the fake Arnold and the fake RevenueCat customer,
 * in English and Ukrainian, for a starter prompt and a typed message.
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
  act,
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
import { storage } from "~/lib/mmkv";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { sentAnalytics } from "~/test-utils/fake-analytics";
import { FAKE_ARNOLD_REPLY, fakeArnold } from "~/test-utils/fake-arnold";
import {
  FAKE_PUBLIC_API_URL,
  FAKE_USER_ID,
} from "~/test-utils/fake-public-api";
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
jest.mock("react-native-reanimated", () => {
  const { View } =
    jest.requireActual<typeof import("react-native")>("react-native");

  const transition = { duration: () => transition };

  return {
    __esModule: true,
    default: {
      createAnimatedComponent: <T,>(component: T) => component,
      View,
    },
    createAnimatedComponent: <T,>(component: T) => component,
    FadeIn: transition,
    FadeOut: transition,
    runOnJS: <T,>(fn: T) => fn,
    useAnimatedProps: () => ({}),
    useAnimatedStyle: () => ({}),
    useDerivedValue: (fn: () => unknown) => ({ value: fn() }),
    useSharedValue: <T,>(value: T) => ({ value }),
    withTiming: <T,>(value: T) => value,
  };
});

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
/** The Arnold route's params: the planner hands its message over here. */
const mockParams: { current: { initialMessage?: string } } = { current: {} };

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
    useRouter: () => ({ ...stub.stubRouter, setParams: jest.fn() }),
  };
});

// Each test that sends runs a whole turn through the real eve runtime.
jest.setTimeout(30_000);

const { EXPO_PUBLIC_API_URL } = process.env;

let queryClient: QueryClient;

/** What analytics hears of a message that reached Arnold: that it went, and nothing of it. */
const MESSAGE_SENT = { name: "Arnold Message Sent", properties: undefined };

/** Renders the screen; `settled: false` for one whose read is held. */
const mount = async ({ settled = true } = {}) => {
  queryClient = createTestQueryClient();
  await render(
    <QueryClientProvider client={queryClient}>
      <InAppLanguage>
        <ArnoldScreen />
        <Toaster />
      </InAppLanguage>
    </QueryClientProvider>
  );

  if (settled) {
    await settle(queryClient);
  }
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
  mockPresentPaywall.mockClear();
  mockParams.current = {};
});

afterEach(() => {
  process.env.EXPO_PUBLIC_API_URL = EXPO_PUBLIC_API_URL;
});

describe.each([
  {
    composer: "Message Arnold",
    device: "en-US",
    name: "English",
    send: "Send message",
    starter: "Review my active plan",
  },
  {
    composer: "Повідомлення для Arnold",
    device: "uk-UA",
    name: "Ukrainian",
    send: "Надіслати повідомлення",
    starter: "Переглянь мій активний план",
  },
])("the Pro gate in $name", (copy) => {
  beforeEach(() => {
    setDeviceLanguages([copy.device]);
  });

  const composer = () => screen.getByPlaceholderText(copy.composer);

  /** Waits for Arnold's answer to land. */
  const answered = async () => {
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);
  };

  const tapStarter = async () => {
    await userEvent
      .setup()
      .press(screen.getByRole("button", { name: copy.starter }));
    await settle(queryClient);
  };

  const typeAndSend = async (text: string) => {
    const user = userEvent.setup();
    await user.type(composer(), text);
    await user.press(screen.getByLabelText(copy.send));
    await settle(queryClient);
  };

  describe("a starter prompt", () => {
    it("sends a Pro User's starter once a read still on its way answers", async () => {
      fakeRevenueCat.setPro("renewing");
      const release = fakeRevenueCat.holdReads();
      await mount({ settled: false });

      // Nothing to tap while the entitlement isn't known.
      expect(screen.queryByRole("button", { name: copy.starter })).toBeNull();

      await act(() => {
        release();
      });
      await settle(queryClient);
      await tapStarter();
      await answered();

      expect(mockPresentPaywall).not.toHaveBeenCalled();
      expect(fakeArnold.sent.map(({ text }) => text)).toEqual([copy.starter]);
      expect(sentAnalytics.events()).toEqual([MESSAGE_SENT]);
      expect(composer().props.value).toBe("");
    });

    it("sends a Pro User's starter while RevenueCat doesn't know them yet", async () => {
      fakeRevenueCat.startAnonymous();
      fakeRevenueCat.setPro("renewing");
      await mount();
      await tapStarter();
      await answered();

      expect(mockPresentPaywall).not.toHaveBeenCalled();
      expect(fakeRevenueCat.logIns).toContain(FAKE_USER_ID);
      expect(fakeArnold.sent.map(({ text }) => text)).toEqual([copy.starter]);
      expect(composer().props.value).toBe("");
    });

    it("shows a free User the paywall, the starter kept in the composer", async () => {
      await mount();
      await tapStarter();

      expect(mockPresentPaywall).toHaveBeenCalledTimes(1);
      expect(sentAnalytics.events()).toEqual([
        { name: "Paywall Opened", properties: { source: "arnold_send" } },
      ]);
      expect(composer().props.value).toBe(copy.starter);
      expect(fakeArnold.sent).toEqual([]);
    });

    it("empties the composer of a refused starter once it goes out", async () => {
      await mount();
      await tapStarter();

      expect(composer().props.value).toBe(copy.starter);

      // Bought Fitme Pro from the paywall.
      fakeRevenueCat.setPro("renewing");
      await act(async () => {
        await queryClient.invalidateQueries({ queryKey: ["rc-is-pro"] });
      });
      await settle(queryClient);
      await tapStarter();
      await answered();

      expect(mockPresentPaywall).toHaveBeenCalledTimes(1);
      expect(fakeArnold.sent.map(({ text }) => text)).toEqual([copy.starter]);
      // The refused try sent nothing; the one that went out, one message.
      expect(sentAnalytics.events()).toEqual([
        { name: "Paywall Opened", properties: { source: "arnold_send" } },
        MESSAGE_SENT,
      ]);
      expect(composer().props.value).toBe("");
    });

    it("empties the composer after a typed message", async () => {
      fakeRevenueCat.startAnonymous();
      fakeRevenueCat.setPro("renewing");
      await mount();
      await typeAndSend("Hi");
      await answered();

      expect(mockPresentPaywall).not.toHaveBeenCalled();
      expect(fakeArnold.sent.map(({ text }) => text)).toEqual(["Hi"]);
      expect(composer().props.value).toBe("");
    });
  });

  describe("a typed message", () => {
    it("sends a Pro User's message while RevenueCat doesn't know them yet", async () => {
      fakeRevenueCat.startAnonymous();
      fakeRevenueCat.setPro("renewing");
      await mount();
      await typeAndSend("Hi");
      await answered();

      expect(mockPresentPaywall).not.toHaveBeenCalled();
      expect(fakeArnold.sent.map(({ text }) => text)).toEqual(["Hi"]);
      expect(sentAnalytics.events()).toEqual([MESSAGE_SENT]);
      expect(composer().props.value).toBe("");
    });

    it("shows a free User the paywall, the message kept in the composer", async () => {
      await mount();
      await typeAndSend("Hi");

      expect(mockPresentPaywall).toHaveBeenCalledTimes(1);
      expect(sentAnalytics.events()).toEqual([
        { name: "Paywall Opened", properties: { source: "arnold_send" } },
      ]);
      expect(composer().props.value).toBe("Hi");
      expect(fakeArnold.sent).toEqual([]);
    });
  });

  describe("a planner's message", () => {
    it("sends a Pro User's message", async () => {
      fakeRevenueCat.setPro("renewing");
      mockParams.current = { initialMessage: "Build me a plan" };
      await mount();
      await answered();

      expect(mockPresentPaywall).not.toHaveBeenCalled();
      expect(fakeArnold.sent.map(({ text }) => text)).toEqual([
        "Build me a plan",
      ]);
      expect(sentAnalytics.events()).toEqual([MESSAGE_SENT]);
    });

    it("shows a free User the paywall, the message kept in the composer", async () => {
      mockParams.current = { initialMessage: "Build me a plan" };
      await mount();

      expect(mockPresentPaywall).toHaveBeenCalledTimes(1);
      expect(sentAnalytics.events()).toEqual([
        { name: "Paywall Opened", properties: { source: "arnold_send" } },
      ]);
      expect(composer().props.value).toBe("Build me a plan");
      expect(fakeArnold.sent).toEqual([]);
    });
  });
});
