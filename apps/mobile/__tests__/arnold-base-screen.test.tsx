/**
 * The Arnold screen's base, behind the Arnold redesign flag (project "Arnold
 * redesign: cards and Plan Proposals"): the real screen over the fake Arnold
 * and the fake Public API, which serves the model list, in English and
 * Ukrainian. The header's title is drawn from its `headerTitle`, and its
 * menu through the dropdown menu's stand-in. Each ticket of the redesign's
 * base screen adds its part here; with the flag off, the screen's own tests
 * (`arnold-screen.test.tsx`, `model-picker-screen.test.tsx`) hold today's.
 */
import { arnoldModels, defaultArnoldModelId } from "@fitme/core";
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
  within,
} from "@testing-library/react-native";
import type { ReactNode } from "react";
import { AccessibilityInfo, Alert } from "react-native";
import type { AlertButton } from "react-native";

import ArnoldScreen from "~/app/(tabs)/arnold/index";
import { COMPOSER_FIELD } from "~/components/chat/prompt-input";
import { Toaster } from "~/components/ui/toast";
import {
  clearArnoldAttachments,
  setConversationAttachmentCount,
} from "~/hooks/arnold-attachments";
import {
  pickLibraryPhotos,
  readAttachmentDataUrl,
  takePhoto,
} from "~/lib/arnold-attachment-picker";
import type { PickedImage } from "~/lib/arnold-attachment-picker";
import { savedArnoldSessionId } from "~/lib/arnold-chat";
import { SELECTED_MODEL_KEY } from "~/lib/arnold-model";
import { setArnoldRedesignEnabled } from "~/lib/feature-flags";
import { storage } from "~/lib/mmkv";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { FAKE_ARNOLD_REPLY, fakeArnold } from "~/test-utils/fake-arnold";
import {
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
  useUser: () => ({ user: { id: "user_arnold_base_screen" } }),
}));

jest.mock("~/lib/clerk", () => ({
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

jest.mock("react-native-purchases-ui", () => ({
  __esModule: true,
  default: { presentPaywall: jest.fn() },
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
    useLocalSearchParams: () => stub.useStubParams({}),
    useRouter: () => ({ ...stub.stubRouter, setParams: jest.fn() }),
  };
});

// Each test that sends runs a whole turn through the real eve runtime.
jest.setTimeout(30_000);

const MODELS_ROUTE = "GET /v1/arnold/models";

const defaultModel = arnoldModels.find(({ id }) => id === defaultArnoldModelId);
const otherModel = arnoldModels.find(({ id }) => id !== defaultArnoldModelId);

if (!(defaultModel && otherModel)) {
  throw new Error("the served list needs its default and another model");
}

const { EXPO_PUBLIC_API_URL } = process.env;

let queryClient: QueryClient;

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

beforeEach(() => {
  storage.clearAll();
  fileSystem.reset();
  resetStubRouter();
  fakeArnold.install();
  process.env.EXPO_PUBLIC_ARNOLD_URL = fakeArnold.baseUrl;
  process.env.EXPO_PUBLIC_API_URL = FAKE_PUBLIC_API_URL;
  setArnoldRedesignEnabled(true);
  clearArnoldAttachments();
  setConversationAttachmentCount(0);
  jest.mocked(pickLibraryPhotos).mockReset();
  jest.mocked(takePhoto).mockReset();
  jest
    .mocked(readAttachmentDataUrl)
    .mockReset()
    .mockResolvedValue("data:image/jpeg;base64,/9j/AA==");
  jest.spyOn(Alert, "alert").mockReturnValue(undefined).mockClear();
});

afterEach(() => {
  process.env.EXPO_PUBLIC_API_URL = EXPO_PUBLIC_API_URL;
  jest.mocked(Alert.alert).mockRestore();
});

/** Every alert the screen showed: its title, message and buttons. */
const alerts = () =>
  jest.mocked(Alert.alert).mock.calls as [string, string, AlertButton[]?][];

/** Presses the last alert's button named `label`, as the User would. */
const pressInAlert = async (label: string) => {
  const button = alerts()
    .at(-1)?.[2]
    ?.find(({ text }) => text === label);

  if (!button) {
    throw new Error(`no alert button named ${label}`);
  }

  await act(() => {
    button.onPress?.();
  });
};

describe.each([
  {
    chooseModel: "Choose a model",
    composer: "Message Arnold",
    device: "en-US",
    language: "en",
    name: "English",
    newConversation: "New conversation",
    send: "Send message",
  },
  {
    chooseModel: "Вибрати модель",
    composer: "Повідомлення для Arnold",
    device: "uk-UA",
    language: "uk",
    name: "Ukrainian",
    newConversation: "Нова розмова",
    send: "Надіслати повідомлення",
  },
])("the header in $name", (copy) => {
  beforeEach(() => {
    setDeviceLanguages([copy.device]);
  });

  /** The title's menu button, named by the title and the model. */
  const title = (label: string) =>
    screen.getByRole("button", { name: `Arnold, ${label}` });

  /** The open menu's items, each as its label and whether it's checked. */
  const menuItems = () =>
    screen.getAllByRole("menuitem").map((item) => ({
      checked: item.props.accessibilityState?.selected,
      label: item.props.accessibilityLabel,
    }));

  /** Sends `text` and waits for Arnold's answer. */
  const send = async (text: string) => {
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText(copy.composer), text);
    await user.press(screen.getByLabelText(copy.send));
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);
  };

  it("shows the current model under the title, which says it opens a menu", async () => {
    await mount();

    // Drawn, but hidden from VoiceOver: the menu button reads both as one.
    expect(
      screen.getByText("Arnold", { includeHiddenElements: true })
    ).toBeTruthy();
    expect(
      screen.getByText(defaultModel.label, { includeHiddenElements: true })
    ).toBeTruthy();
    expect(screen.queryByText(defaultModel.label)).toBeNull();
    expect(title(defaultModel.label).props.accessibilityHint).toBe(
      copy.chooseModel
    );
  });

  it("holds only New Conversation on the right", async () => {
    await mount();

    const items = screen.getByTestId("header-items");

    expect(
      screen
        .getAllByRole("button")
        .filter((button) => items.children.includes(button))
        .map((button) => button.props.accessibilityLabel)
    ).toEqual([copy.newConversation]);
  });

  it("opens a menu of the served models, the current one checked", async () => {
    await mount();
    await userEvent.setup().press(title(defaultModel.label));

    expect(menuItems()).toEqual(
      arnoldModels.map(({ id, label }) => ({
        checked: id === defaultArnoldModelId,
        label,
      }))
    );
  });

  it("saves a pick as the model picker does, and the next send carries it", async () => {
    await mount();
    const user = userEvent.setup();
    await user.press(title(defaultModel.label));
    await user.press(screen.getByRole("menuitem", { name: otherModel.label }));

    expect(storage.getString(SELECTED_MODEL_KEY)).toBe(otherModel.id);
    expect(title(otherModel.label)).toBeTruthy();
    expect(screen.queryByRole("menuitem")).toBeNull();

    await user.press(title(otherModel.label));
    expect(
      menuItems()
        .filter(({ checked }) => checked)
        .map(({ label }) => label)
    ).toEqual([otherModel.label]);

    await send("Hi");

    expect(fakeArnold.sent.at(-1)?.clientContext).toMatchObject({
      language: copy.language,
      model: otherModel.id,
    });
  });

  it("reads Arnold alone and opens nothing without a served list, and chat still works", async () => {
    fakePublicApi.failNext(MODELS_ROUTE, "network");
    await mount();

    expect(screen.getByRole("header", { name: "Arnold" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Arnold, /u })).toBeNull();
    expect(screen.queryByText(defaultModel.label)).toBeNull();

    await send("Hi");

    expect(fakeArnold.sent.at(-1)?.clientContext).not.toHaveProperty("model");
  });
});

describe.each([
  {
    cancel: "Cancel",
    composer: "Message Arnold",
    confirm: "Start New Conversation",
    device: "en-US",
    message: "This one will be gone for good.",
    name: "English",
    newConversation: "New conversation",
    send: "Send message",
    title: "Start a new conversation?",
  },
  {
    cancel: "Скасувати",
    composer: "Повідомлення для Arnold",
    confirm: "Почати нову розмову",
    device: "uk-UA",
    message: "Цю буде видалено назавжди.",
    name: "Ukrainian",
    newConversation: "Нова розмова",
    send: "Надіслати повідомлення",
    title: "Почати нову розмову?",
  },
])("New Conversation in $name", (copy) => {
  const USER_ID = "user_arnold_base_screen";

  beforeEach(() => {
    setDeviceLanguages([copy.device]);
  });

  const newConversationButton = () =>
    screen.getByRole("button", { name: copy.newConversation });

  /** Sends `text` and waits for Arnold's answer and the saved turn. */
  const send = async (text: string) => {
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText(copy.composer), text);
    await user.press(screen.getByLabelText(copy.send));
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);
  };

  it("asks first, with the Conversation's cost and a destructive confirm", async () => {
    await mount();
    await send("Hi");
    await userEvent.setup().press(newConversationButton());

    expect(alerts()).toEqual([
      [
        copy.title,
        copy.message,
        [
          expect.objectContaining({ style: "cancel", text: copy.cancel }),
          expect.objectContaining({
            style: "destructive",
            text: copy.confirm,
          }),
        ],
      ],
    ]);
  });

  it("keeps every message and the saved Conversation on Cancel", async () => {
    await mount();
    await send("Hi");
    const sessionId = savedArnoldSessionId(USER_ID);
    expect(sessionId).toBeTruthy();

    await userEvent.setup().press(newConversationButton());
    await pressInAlert(copy.cancel);
    await settle(queryClient);

    expect(screen.getByText("Hi")).toBeTruthy();
    expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    expect(savedArnoldSessionId(USER_ID)).toBe(sessionId);
  });

  it("starts a new Conversation and forgets the saved one on confirm", async () => {
    await mount();
    await send("Hi");
    const firstSession = savedArnoldSessionId(USER_ID);

    await userEvent.setup().press(newConversationButton());
    await pressInAlert(copy.confirm);
    await settle(queryClient);

    expect(screen.queryByText("Hi")).toBeNull();
    expect(screen.queryByText(FAKE_ARNOLD_REPLY)).toBeNull();
    expect(savedArnoldSessionId(USER_ID)).toBeUndefined();

    await send("Again");

    expect(savedArnoldSessionId(USER_ID)).not.toBe(firstSession);
  });

  it("asks nothing on an empty Conversation", async () => {
    await mount();
    await userEvent.setup().press(newConversationButton());
    await settle(queryClient);

    expect(alerts()).toEqual([]);
    expect(newConversationButton()).toBeEnabled();
  });

  it("is disabled while a turn runs", async () => {
    const release = fakeArnold.holdNextToolCall({
      name: "get_plans",
      output: [],
    });

    await mount();
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText(copy.composer), "Hi");
    await user.press(screen.getByLabelText(copy.send));

    await waitFor(() => {
      expect(newConversationButton()).toBeDisabled();
    });

    release();
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);
    expect(newConversationButton()).toBeEnabled();
  });
});

describe("the header with the Arnold redesign off", () => {
  it("is today's: the plain title and the model picker's button", async () => {
    setArnoldRedesignEnabled(false);
    await mount();

    expect(screen.queryByRole("button", { name: /^Arnold, /u })).toBeNull();
    expect(
      screen.getByRole("button", { name: defaultModel.label })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "New conversation" })
    ).toBeTruthy();
  });

  it("resets at once, asking nothing, as today", async () => {
    setArnoldRedesignEnabled(false);
    await mount();
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Message Arnold"), "Hi");
    await user.press(screen.getByLabelText("Send message"));
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);

    await user.press(screen.getByRole("button", { name: "New conversation" }));
    await settle(queryClient);

    expect(alerts()).toEqual([]);
    expect(screen.queryByText(FAKE_ARNOLD_REPLY)).toBeNull();
  });
});

describe.each([
  {
    addToChat: "Add to chat",
    cameraDenied: "Camera Access Needed",
    chooseFromLibrary: "Choose from Library",
    composer: "Message Arnold",
    conversationFull:
      "A conversation can hold 10 photos. Start a new conversation to add more.",
    device: "en-US",
    name: "English",
    openSettings: "Open Settings",
    perMessageLimit: "You can add up to 4 photos to a message.",
    pickFailed: "Couldn't add that photo. Try another one.",
    pickedPhoto: (position: number, total: number) =>
      `Photo ${position} of ${total}`,
    send: "Send message",
    takePhoto: "Take Photo",
  },
  {
    addToChat: "Додати до чату",
    cameraDenied: "Потрібен доступ до камери",
    chooseFromLibrary: "Вибрати з бібліотеки",
    composer: "Повідомлення для Arnold",
    conversationFull:
      "У розмові може бути до 10 фото. Почніть нову розмову, щоб додати ще.",
    device: "uk-UA",
    name: "Ukrainian",
    openSettings: "Відкрити Параметри",
    perMessageLimit: "В одне повідомлення можна додати не більше 4 фото.",
    pickFailed: "Не вдалося додати це фото. Спробуйте інше.",
    pickedPhoto: (position: number, total: number) =>
      `Фото ${position} з ${total}`,
    send: "Надіслати повідомлення",
    takePhoto: "Зробити фото",
  },
])('the composer\'s "+" menu in $name', (copy) => {
  beforeEach(() => {
    setDeviceLanguages([copy.device]);
  });

  /** A re-encoded JPEG on this device, as the picker answers one. */
  const photo = (name: string): PickedImage => {
    const uri = `file:///photos/${name}.jpg`;
    fileSystem.write(uri, `${name}-bytes`);

    return { height: 1200, uri, width: 1600 };
  };

  const photos = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, index) => photo(`${prefix}-${index}`));

  /** Opens the "+" menu, as the User does. */
  const openMenu = async () => {
    await userEvent
      .setup()
      .press(screen.getByRole("button", { name: copy.addToChat }));
  };

  const item = (name: string) => screen.getByRole("menuitem", { name });

  /** Opens the menu and presses the item named `name`. */
  const choose = async (name: string) => {
    await openMenu();
    await userEvent.setup().press(item(name));
    await settle(queryClient);
  };

  /** The thumbnails picked for the next message, by their spoken names. */
  const pickedPhotos = () =>
    screen
      .queryAllByLabelText(/^(Photo|Фото) \d+ (of|з) \d+$/u)
      .map((thumbnail) => thumbnail.props.accessibilityLabel);

  /** Sends what's in the composer and waits for Arnold's answer. */
  const send = async (text: string) => {
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText(copy.composer), text);
    await user.press(screen.getByLabelText(copy.send));
    const turns = fakeArnold.sent.length;
    await waitFor(() => {
      expect(screen.getAllByText(FAKE_ARNOLD_REPLY)).toHaveLength(turns);
    });
    await settle(queryClient);
  };

  /** Picks `count` photos from the library and sends them. */
  const sendPhotos = async (prefix: string, count: number) => {
    jest
      .mocked(pickLibraryPhotos)
      .mockResolvedValueOnce({ failed: 0, images: photos(prefix, count) });
    await choose(copy.chooseFromLibrary);
    await send(prefix);
  };

  it("sits inside the composer, before the text field", async () => {
    await mount();
    const field = within(screen.getByTestId(COMPOSER_FIELD));

    expect(field.getByRole("button", { name: copy.addToChat })).toBeTruthy();
    expect(field.getByPlaceholderText(copy.composer)).toBeTruthy();
  });

  it("draws Send lime once it can send, and as today while it can't", async () => {
    await mount();
    const sendButton = () => screen.getByRole("button", { name: copy.send });

    expect(sendButton()).toBeDisabled();
    expect(sendButton().props.className).toContain("bg-secondary");

    await userEvent
      .setup()
      .type(screen.getByPlaceholderText(copy.composer), "Hi");

    expect(sendButton()).toBeEnabled();
    expect(sendButton().props.className).toContain("bg-primary");
  });

  it("holds Take Photo and Choose from Library, and opens no sheet", async () => {
    await mount();
    await openMenu();

    expect(
      screen
        .getAllByRole("menuitem")
        .map((menuItem) => menuItem.props.accessibilityLabel)
    ).toEqual([copy.takePhoto, copy.chooseFromLibrary]);
    expect(pushedRoutes()).toEqual([]);
  });

  it("adds a photo taken with Take Photo to the composer", async () => {
    jest
      .mocked(takePhoto)
      .mockResolvedValue({ image: photo("gym"), status: "taken" });
    await mount();
    await choose(copy.takePhoto);

    expect(takePhoto).toHaveBeenCalledTimes(1);
    expect(pickedPhotos()).toEqual([copy.pickedPhoto(1, 1)]);
    expect(pushedRoutes()).toEqual([]);
  });

  it("adds photos chosen from the library, asking for the slots left", async () => {
    jest
      .mocked(pickLibraryPhotos)
      .mockResolvedValueOnce({ failed: 0, images: photos("a", 1) })
      .mockResolvedValueOnce({ failed: 0, images: photos("b", 2) });
    await mount();
    await choose(copy.chooseFromLibrary);
    await choose(copy.chooseFromLibrary);

    expect(jest.mocked(pickLibraryPhotos).mock.calls).toEqual([[4], [3]]);
    expect(pickedPhotos()).toEqual([
      copy.pickedPhoto(1, 3),
      copy.pickedPhoto(2, 3),
      copy.pickedPhoto(3, 3),
    ]);
  });

  it("disables both items at the message limit, saying why", async () => {
    jest
      .mocked(pickLibraryPhotos)
      .mockResolvedValue({ failed: 0, images: photos("a", 4) });
    await mount();
    await choose(copy.chooseFromLibrary);
    await openMenu();

    for (const name of [copy.takePhoto, copy.chooseFromLibrary]) {
      expect(item(name)).toBeDisabled();
    }

    expect(screen.getAllByText(copy.perMessageLimit)).toHaveLength(2);

    await userEvent.setup().press(item(copy.takePhoto));
    expect(takePhoto).not.toHaveBeenCalled();
  });

  it("disables both items at the Conversation limit, naming it, and keeps the notice", async () => {
    await mount();

    // 4 + 4 + 2 over three turns, one after another: each send waits for
    // the turn before it.
    await sendPhotos("first", 4);
    await sendPhotos("second", 4);
    await sendPhotos("third", 2);

    // The notice above the composer stays as it is.
    expect(screen.getByText(copy.conversationFull)).toBeTruthy();

    await openMenu();

    for (const name of [copy.takePhoto, copy.chooseFromLibrary]) {
      expect(item(name)).toBeDisabled();
    }

    expect(screen.getAllByText(copy.conversationFull)).toHaveLength(3);
    expect(screen.queryByText(copy.perMessageLimit)).toBeNull();
  });

  it("offers Settings when camera access is off for good", async () => {
    jest.mocked(takePhoto).mockResolvedValue({ status: "denied" });
    await mount();
    await choose(copy.takePhoto);

    expect(alerts()).toEqual([
      [
        copy.cameraDenied,
        expect.any(String),
        [
          expect.objectContaining({ style: "cancel" }),
          expect.objectContaining({ text: copy.openSettings }),
        ],
      ],
    ]);
    expect(pickedPhotos()).toEqual([]);
  });

  it("says so in a toast when no photo could be read", async () => {
    jest.mocked(pickLibraryPhotos).mockResolvedValue({ failed: 1, images: [] });
    jest.mocked(takePhoto).mockRejectedValue(new Error("No camera"));
    await mount();
    await choose(copy.chooseFromLibrary);

    expect(screen.getAllByText(copy.pickFailed)).toHaveLength(1);

    await choose(copy.takePhoto);

    expect(screen.getAllByText(copy.pickFailed)).toHaveLength(2);
    expect(pickedPhotos()).toEqual([]);
  });

  it("changes nothing when the picker or the camera is cancelled", async () => {
    jest.mocked(pickLibraryPhotos).mockResolvedValue(null);
    jest.mocked(takePhoto).mockResolvedValue({ status: "cancelled" });
    await mount();
    await choose(copy.chooseFromLibrary);
    await choose(copy.takePhoto);

    expect(pickedPhotos()).toEqual([]);
    expect(alerts()).toEqual([]);
    expect(screen.queryByText(copy.pickFailed)).toBeNull();
    expect(pushedRoutes()).toEqual([]);
  });
});

describe('the composer\'s "+" with the Arnold redesign off', () => {
  it("opens the Attachments sheet, as today", async () => {
    setArnoldRedesignEnabled(false);
    await mount();
    await userEvent
      .setup()
      .press(screen.getByRole("button", { name: "Add to chat" }));

    expect(screen.queryByRole("menuitem")).toBeNull();
    expect(pushedRoutes()).toEqual([
      expect.objectContaining({ pathname: "/arnold/attachments" }),
    ]);
  });

  it("stands outside the composer, with today's white Send", async () => {
    setArnoldRedesignEnabled(false);
    await mount();

    expect(
      within(screen.getByTestId(COMPOSER_FIELD)).queryByRole("button", {
        name: "Add to chat",
      })
    ).toBeNull();

    await userEvent
      .setup()
      .type(screen.getByPlaceholderText("Message Arnold"), "Hi");

    expect(
      screen.getByRole("button", { name: "Send message" }).props.className
    ).toContain("bg-foreground");
  });
});

describe.each([
  {
    composer: "Message Arnold",
    confirm: "Start New Conversation",
    description: "About your training, plans and workouts",
    device: "en-US",
    name: "English",
    newConversation: "New conversation",
    send: "Send message",
    starters: [
      "Build me a plan",
      "Review my active plan",
      "How did my last week go?",
      "How do I do an exercise?",
    ],
    title: "Ask Arnold",
  },
  {
    composer: "Повідомлення для Arnold",
    confirm: "Почати нову розмову",
    description: "Про ваші тренування, плани й заняття",
    device: "uk-UA",
    name: "Ukrainian",
    newConversation: "Нова розмова",
    send: "Надіслати повідомлення",
    starters: [
      "Склади мені план",
      "Переглянь мій активний план",
      "Як пройшов мій минулий тиждень?",
      "Як правильно виконувати вправу?",
    ],
    title: "Запитайте Arnold",
  },
])("the empty state in $name", (copy) => {
  beforeEach(() => {
    setDeviceLanguages([copy.device]);
  });

  /** The starter prompts on screen, by their spoken names. */
  const starters = () =>
    copy.starters.filter(
      (starter) => screen.queryByRole("button", { name: starter }) !== null
    );

  /** Taps the starter `text` and waits for Arnold's answer. */
  const start = async (text: string) => {
    await userEvent.setup().press(screen.getByRole("button", { name: text }));
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);
  };

  it("greets the User and offers the four starter prompts as buttons", async () => {
    await mount();

    expect(screen.getByRole("heading", { name: copy.title })).toBeTruthy();
    expect(screen.getByText(copy.description)).toBeTruthy();
    expect(starters()).toEqual(copy.starters);
  });

  it.each([0, 1, 2, 3])(
    "sends starter %i's exact text as the User's own message",
    async (index) => {
      const text = copy.starters[index] ?? "";
      await mount();
      await start(text);

      expect(fakeArnold.sent).toEqual([
        expect.objectContaining({
          parts: [{ text, type: "text" }],
          text,
        }),
      ]);
      expect(screen.getByText(text)).toBeTruthy();
    }
  );

  it("is gone once a message exists, and back after New Conversation", async () => {
    await mount();
    const [first] = copy.starters;
    await start(first ?? "");

    expect(starters()).toEqual([]);
    expect(screen.queryByText(copy.description)).toBeNull();

    await userEvent
      .setup()
      .press(screen.getByRole("button", { name: copy.newConversation }));
    await pressInAlert(copy.confirm);
    await settle(queryClient);

    expect(starters()).toEqual(copy.starters);
  });

  it("is gone once a typed message is sent, as with a starter", async () => {
    await mount();
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText(copy.composer), "Hi");
    await user.press(screen.getByLabelText(copy.send));
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);

    expect(starters()).toEqual([]);
  });

  it("leaves a typed draft in the composer", async () => {
    await mount();
    const [first] = copy.starters;
    await userEvent
      .setup()
      .type(screen.getByPlaceholderText(copy.composer), "Draft");
    await start(first ?? "");

    expect(screen.getByPlaceholderText(copy.composer).props.value).toBe(
      "Draft"
    );
    expect(fakeArnold.sent.map(({ text }) => text)).toEqual([first]);
  });
});

describe("the empty state with the Arnold redesign off", () => {
  it("is today's, with no starter prompts", async () => {
    setArnoldRedesignEnabled(false);
    await mount();

    expect(screen.getByText("Ask Arnold")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Build me a plan" })
    ).toBeNull();
  });
});

/** Lets the fake write whatever it would, a few macrotasks on. */
const drain = async () => {
  for (let tick = 0; tick < 10; tick += 1) {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    setTimeout(resolve, 0);
    // oxlint-disable-next-line no-await-in-loop -- one macrotask at a time
    await promise;
  }
};

const NARRATION = "Let me look.";

/** Every tool name a held call in these tests uses: none may show. */
const TOOL_NAMES = /get_active_plan|search_exercises|some_unknown_tool/u;

describe.each([
  {
    composer: "Message Arnold",
    device: "en-US",
    name: "English",
    plan: "Reading your plan…",
    search: "Searching exercises…",
    send: "Send message",
    starter: "Build me a plan",
    stop: "Stop answering",
    working: "Working…",
  },
  {
    composer: "Повідомлення для Arnold",
    device: "uk-UA",
    name: "Ukrainian",
    plan: "Читаю ваш план…",
    search: "Шукаю вправи…",
    send: "Надіслати повідомлення",
    starter: "Склади мені план",
    stop: "Зупинити відповідь",
    working: "Працюю…",
  },
])("Stop and the status line in $name", (copy) => {
  let announce: jest.SpiedFunction<
    typeof AccessibilityInfo.announceForAccessibilityWithOptions
  >;

  beforeEach(() => {
    setDeviceLanguages([copy.device]);
    announce = jest
      .spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions")
      .mockReturnValue(undefined);
  });

  afterEach(() => {
    announce.mockRestore();
  });

  /** Types `text` and presses Send. */
  const send = async (text: string) => {
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText(copy.composer), text);
    await user.press(screen.getByRole("button", { name: copy.send }));
  };

  it("turns Send into Stop while a turn runs, and back once it ends", async () => {
    const release = fakeArnold.holdNextToolCall({
      name: "get_active_plan",
      output: { success: true },
    });

    await mount();
    await send("Show my plan");

    await expect(
      screen.findByRole("button", { name: copy.stop })
    ).resolves.toBeTruthy();
    expect(screen.queryByRole("button", { name: copy.send })).toBeNull();

    await act(async () => {
      release();
      await drain();
    });
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);

    expect(screen.queryByRole("button", { name: copy.stop })).toBeNull();
    expect(screen.getByRole("button", { name: copy.send })).toBeTruthy();
  });

  it("cancels the turn on Stop, keeps the streamed text and shows no error", async () => {
    const release = fakeArnold.holdNextToolCall(
      { name: "get_active_plan", output: { success: true } },
      { narration: NARRATION }
    );

    await mount();
    await send("Show my plan");
    await userEvent
      .setup()
      .press(await screen.findByRole("button", { name: copy.stop }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: copy.send })).toBeTruthy();
    });

    // Nothing more arrives for the cancelled turn.
    await act(async () => {
      release();
      await drain();
    });
    await settle(queryClient);

    expect(screen.getByText(NARRATION)).toBeTruthy();
    expect(screen.getByText("Show my plan")).toBeTruthy();
    expect(screen.queryByText(FAKE_ARNOLD_REPLY)).toBeNull();
    expect(screen.queryByText(copy.plan)).toBeNull();
    // Not an error: no error state, and the message isn't given back.
    expect(screen.getByPlaceholderText(copy.composer).props.value).toBe("");
    expect(
      screen.queryByText(/Something went wrong|Щось пішло не так/u)
    ).toBeNull();
  });

  it("keeps the stopped turn's text when the screen is opened again", async () => {
    const release = fakeArnold.holdNextToolCall(
      { name: "get_active_plan", output: { success: true } },
      { narration: NARRATION }
    );

    await mount();
    await send("Show my plan");
    await userEvent
      .setup()
      .press(await screen.findByRole("button", { name: copy.stop }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: copy.send })).toBeTruthy();
    });
    await act(async () => {
      release();
      await drain();
    });
    await settle(queryClient);
    await screen.unmount();

    await mount();
    await waitFor(() => {
      expect(screen.getByText(NARRATION)).toBeTruthy();
    });
    expect(screen.getByText("Show my plan")).toBeTruthy();
    expect(screen.queryByText(copy.plan)).toBeNull();
    // The resumed Conversation has caught up and takes the next message.
    await send("Hi again");
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);
  });

  it("shows Stop and the status of a turn still running when the screen is opened again", async () => {
    const release = fakeArnold.holdNextToolCall({
      name: "get_active_plan",
      output: { success: true },
    });

    await mount();
    await send("Show my plan");
    await screen.findByText(copy.plan);
    await screen.unmount();

    await mount();
    await expect(screen.findByText(copy.plan)).resolves.toBeTruthy();
    await userEvent
      .setup()
      .press(await screen.findByRole("button", { name: copy.stop }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: copy.send })).toBeTruthy();
    });
    expect(screen.queryByText(copy.plan)).toBeNull();

    await act(async () => {
      release();
      await drain();
    });
    await settle(queryClient);
    expect(screen.queryByText(FAKE_ARNOLD_REPLY)).toBeNull();
  });

  it("does no harm when Stop is pressed before Arnold has admitted the turn", async () => {
    const release = fakeArnold.holdNextSend();

    await mount();
    await send("Show my plan");
    // Before anything has arrived, no bubble stands for Arnold's answer.
    expect(screen.queryByText(/^\.\.\./u)).toBeNull();
    await userEvent
      .setup()
      .press(await screen.findByRole("button", { name: copy.stop }));

    await act(async () => {
      release();
      await drain();
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: copy.send })).toBeTruthy();
    });
    await settle(queryClient);

    // There was no turn yet to cancel, so Arnold answers as usual: the
    // message stays, nothing is given back and nothing reads as an error.
    expect(screen.getByText("Show my plan")).toBeTruthy();
    expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    expect(screen.getByPlaceholderText(copy.composer).props.value).toBe("");
    expect(
      screen.queryByText(/Something went wrong|Щось пішло не так/u)
    ).toBeNull();
  });

  it("sends the next message as usual after Stop", async () => {
    fakeArnold.holdNextToolCall({ name: "get_active_plan", output: [] });

    await mount();
    await send("Show my plan");
    await userEvent
      .setup()
      .press(await screen.findByRole("button", { name: copy.stop }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: copy.send })).toBeTruthy();
    });

    await send("Hi again");

    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);
    expect(fakeArnold.sent.map(({ text }) => text)).toEqual([
      "Show my plan",
      "Hi again",
    ]);
  });

  it("says what a known tool is doing, after any narration, and announces it once", async () => {
    const release = fakeArnold.holdNextToolCall(
      { name: "search_exercises", output: [] },
      { narration: NARRATION }
    );

    await mount();
    await send("Find a chest exercise");

    await expect(screen.findByText(copy.search)).resolves.toBeTruthy();
    // Under the narration, still streaming with its cursor.
    expect(screen.getByText(/^Let me look\./u)).toBeTruthy();
    expect(screen.queryByText(TOOL_NAMES)).toBeNull();

    await act(async () => {
      release();
      await drain();
    });
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);

    // Gone once the answer's text has started.
    expect(screen.queryByText(copy.search)).toBeNull();
  });

  it("says Working… for a tool it has no string for, never its name", async () => {
    const release = fakeArnold.holdNextToolCall({
      name: "some_unknown_tool",
      output: {},
    });

    await mount();
    await send("Do something new");

    await expect(screen.findByText(copy.working)).resolves.toBeTruthy();
    expect(screen.queryByText(TOOL_NAMES)).toBeNull();

    await act(async () => {
      release();
      await drain();
    });
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);

    expect(screen.queryByText(copy.working)).toBeNull();
    expect(screen.queryByText(TOOL_NAMES)).toBeNull();
  });

  it("shows no status once the answer has streamed", async () => {
    await mount();
    await send("Hi");
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);

    expect(screen.queryByText(copy.working)).toBeNull();
  });

  it("says Working… from Send, before Arnold's first event, until the turn ends", async () => {
    const release = fakeArnold.holdNextSend();

    await mount();
    await send("Show my plan");

    // Nothing has come back yet: the send itself is still held.
    expect(screen.getByText(copy.working)).toBeTruthy();
    expect(screen.getByText("Show my plan")).toBeTruthy();

    await act(async () => {
      release();
      await drain();
    });
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);

    expect(screen.queryByText(copy.working)).toBeNull();
  });

  it("says Working… from a starter prompt, before Arnold's first event", async () => {
    const release = fakeArnold.holdNextSend();

    await mount();
    await userEvent
      .setup()
      .press(screen.getByRole("button", { name: copy.starter }));

    expect(screen.getByText(copy.working)).toBeTruthy();

    await act(async () => {
      release();
      await drain();
    });
    await settle(queryClient);
    expect(screen.queryByText(copy.working)).toBeNull();
  });

  it("keeps the status line through a tool and the pause after it, then gives way to the answer", async () => {
    const settleCall = fakeArnold.holdNextToolCall(
      { name: "search_exercises", output: [] },
      { holdAnswer: true }
    );

    await mount();
    await send("Find a chest exercise");
    // Working…, or already the tool's own line: never nothing.
    expect(
      screen.queryByText(copy.working) ?? screen.queryByText(copy.search)
    ).not.toBeNull();

    await expect(screen.findByText(copy.search)).resolves.toBeTruthy();

    let answer = () => {
      // Replaced once the call has settled.
    };

    await act(async () => {
      answer = settleCall();
      await drain();
    });

    // The call has its result and no text has come yet: Arnold thinks.
    await waitFor(() => {
      expect(screen.queryByText(copy.search)).toBeNull();
    });
    expect(screen.getByText(copy.working)).toBeTruthy();
    expect(screen.getByRole("button", { name: copy.stop })).toBeTruthy();

    await act(async () => {
      answer();
      await drain();
    });
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);

    expect(screen.queryByText(copy.working)).toBeNull();
    expect(screen.queryByText(copy.search)).toBeNull();
    expect(screen.queryByText(TOOL_NAMES)).toBeNull();
  });

  it("keeps Working… in the pause after a narrated tool", async () => {
    const settleCall = fakeArnold.holdNextToolCall(
      { name: "search_exercises", output: [] },
      { holdAnswer: true, narration: NARRATION }
    );

    await mount();
    await send("Find a chest exercise");
    await screen.findByText(copy.search);

    let answer = () => {
      // Replaced once the call has settled.
    };

    await act(async () => {
      answer = settleCall();
      await drain();
    });
    await waitFor(() => {
      expect(screen.getByText(copy.working)).toBeTruthy();
    });
    expect(screen.getByText(/^Let me look\./u)).toBeTruthy();

    await act(async () => {
      answer();
      await drain();
    });
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);
    expect(screen.queryByText(copy.working)).toBeNull();
  });

  it("removes the status line on Stop", async () => {
    fakeArnold.holdNextToolCall({ name: "search_exercises", output: [] });

    await mount();
    await send("Find a chest exercise");
    await screen.findByText(copy.search);
    await userEvent
      .setup()
      .press(screen.getByRole("button", { name: copy.stop }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: copy.send })).toBeTruthy();
    });
    expect(screen.queryByText(copy.search)).toBeNull();
    expect(screen.queryByText(copy.working)).toBeNull();
  });

  it("removes the status line when the send is refused or fails", async () => {
    fakeArnold.failNextSend("network");

    await mount();
    await send("Show my plan");
    await act(drain);
    await settle(queryClient);

    expect(screen.queryByText(copy.working)).toBeNull();
    // The message is back in the composer for another try.
    expect(screen.getByPlaceholderText(copy.composer).props.value).toBe(
      "Show my plan"
    );
  });

  it("announces once per message that Arnold started working, not at each status", async () => {
    const settleCall = fakeArnold.holdNextToolCall(
      { name: "search_exercises", output: [] },
      { holdAnswer: true }
    );

    await mount();
    await send("Find a chest exercise");
    await screen.findByText(copy.search);
    await act(async () => {
      settleCall()();
      await drain();
    });
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);

    expect(announce.mock.calls).toEqual([[copy.working, { queue: true }]]);
  });
});

describe("Stop and the status line with the Arnold redesign off", () => {
  it("keeps today's Send, with no Stop and no status line", async () => {
    setArnoldRedesignEnabled(false);

    const release = fakeArnold.holdNextToolCall({
      name: "get_active_plan",
      output: { success: true },
    });

    await mount();
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Message Arnold"), "Plan?");
    await user.press(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() => {
      expect(fakeArnold.sent).toHaveLength(1);
    });
    await act(drain);

    expect(screen.queryByRole("button", { name: "Stop answering" })).toBeNull();
    expect(screen.queryByText("Reading your plan…")).toBeNull();

    await act(async () => {
      release();
      await drain();
    });
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);
  });
});

/** Any error line the screen can show, in either language. */
const ERROR_LINE =
  /Something went wrong|Щось пішло не так|Couldn't reach Arnold|Не вдалося зв’язатися/u;

/** Five reads in one model step, as the Claude turn of FIT-942 asked for. */
const FIVE_READS = [
  "get_active_plan",
  "list_exercise_notes",
  "get_workouts_history",
  "get_weekly_goal",
  "get_user_profile",
].map((name) => ({ name, output: { success: true } }));

describe.each([
  {
    addToChat: "Add to chat",
    composer: "Message Arnold",
    device: "en-US",
    generic: "Something went wrong. Try again.",
    name: "English",
    network: "Couldn't reach Arnold. Check your connection and try again.",
    pickedPhoto: "Photo 1 of 1",
    send: "Send message",
    stop: "Stop answering",
    takePhoto: "Take Photo",
  },
  {
    addToChat: "Додати до чату",
    composer: "Повідомлення для Arnold",
    device: "uk-UA",
    generic: "Щось пішло не так. Спробуйте ще раз.",
    name: "Ukrainian",
    network:
      "Не вдалося зв’язатися з Arnold. Перевірте з’єднання й спробуйте ще раз.",
    pickedPhoto: "Фото 1 з 1",
    send: "Надіслати повідомлення",
    stop: "Зупинити відповідь",
    takePhoto: "Зробити фото",
  },
])("a turn's errors in $name (FIT-942)", (copy) => {
  beforeEach(() => {
    setDeviceLanguages([copy.device]);
  });

  const composer = () => screen.getByPlaceholderText(copy.composer);

  /** Types `text` and presses Send. */
  const send = async (text: string) => {
    const user = userEvent.setup();
    await user.type(composer(), text);
    await user.press(screen.getByRole("button", { name: copy.send }));
  };

  it("answers a turn asking for five tools in one step, with no error and nothing given back", async () => {
    fakeArnold.callToolsNextTurn(FIVE_READS);
    await mount();
    await send("Review my current plan");

    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);

    expect(screen.queryByText(ERROR_LINE)).toBeNull();
    expect(composer().props.value).toBe("");
    expect(screen.queryByRole("button", { name: copy.stop })).toBeNull();
  });

  // The cause: on iOS expo/fetch fails a dropped stream's body with
  // URLSession's own words, which eve's reader took for a fatal error
  // rather than a disconnect to read on from.
  it("reads on when the stream breaks mid-turn: no error, Stop until the answer, nothing given back", async () => {
    const release = fakeArnold.holdNextToolCall(
      { name: "get_active_plan", output: { success: true } },
      { narration: NARRATION }
    );

    await mount();
    await send("Review my current plan");
    await screen.findByRole("button", { name: copy.stop });

    await act(async () => {
      fakeArnold.breakStreams(new Error("The network connection was lost."));
      await drain();
    });

    expect(screen.queryByText(ERROR_LINE)).toBeNull();
    expect(composer().props.value).toBe("");
    expect(screen.getByRole("button", { name: copy.stop })).toBeTruthy();

    await act(async () => {
      release();
      await drain();
    });
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);

    expect(screen.queryByText(ERROR_LINE)).toBeNull();
    expect(composer().props.value).toBe("");
    expect(screen.queryByRole("button", { name: copy.stop })).toBeNull();
  });

  it("reads on when the stream breaks and the phone is still offline as eve opens it again", async () => {
    const release = fakeArnold.holdNextToolCall(
      { name: "get_active_plan", output: { success: true } },
      { narration: NARRATION }
    );

    await mount();
    await send("Review my current plan");
    await screen.findByRole("button", { name: copy.stop });

    await act(async () => {
      fakeArnold.failStreamOpens(2);
      fakeArnold.breakStreams(new Error("The network connection was lost."));
      await drain();
    });
    await act(async () => {
      release();
      await drain();
    });
    await waitFor(
      () => {
        expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
      },
      { timeout: 5000 }
    );
    await settle(queryClient);

    expect(screen.queryByText(ERROR_LINE)).toBeNull();
    expect(composer().props.value).toBe("");
    expect(screen.queryByRole("button", { name: copy.stop })).toBeNull();
  });

  it("still shows a send that never reached Arnold, and gives its text and photo back", async () => {
    const uri = "file:///photos/gym.jpg";
    fileSystem.write(uri, "gym-bytes");
    jest.mocked(takePhoto).mockResolvedValue({
      image: { height: 1200, uri, width: 1600 },
      status: "taken",
    });
    fakeArnold.failNextSend("network");
    await mount();
    await userEvent
      .setup()
      .press(screen.getByRole("button", { name: copy.addToChat }));
    await userEvent
      .setup()
      .press(screen.getByRole("menuitem", { name: copy.takePhoto }));
    await settle(queryClient);
    await send("What is this machine?");

    await expect(screen.findByText(copy.network)).resolves.toBeTruthy();
    await waitFor(() => {
      expect(composer().props.value).toBe("What is this machine?");
    });
    expect(screen.getByLabelText(copy.pickedPhoto)).toBeTruthy();
    expect(screen.queryByRole("button", { name: copy.stop })).toBeNull();
  });

  it("keeps a failed turn's echoed message out of the composer, and clears its error on the next send", async () => {
    fakeArnold.failNextTurn();
    await mount();
    await send("Review my current plan");

    await expect(screen.findByText(copy.generic)).resolves.toBeTruthy();
    await settle(queryClient);

    // Arnold took the message: it stays in the Conversation, not the composer.
    expect(screen.getByText("Review my current plan")).toBeTruthy();
    expect(composer().props.value).toBe("");
    expect(screen.queryByRole("button", { name: copy.stop })).toBeNull();

    await send("Try again");
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);

    expect(screen.queryByText(ERROR_LINE)).toBeNull();
    expect(composer().props.value).toBe("");
  });
});

describe("a turn's errors with the Arnold redesign off (FIT-942)", () => {
  beforeEach(() => {
    setArnoldRedesignEnabled(false);
  });

  it("reads on when the stream breaks mid-turn, with no error and nothing given back", async () => {
    const release = fakeArnold.holdNextToolCall({
      name: "get_active_plan",
      output: { success: true },
    });

    await mount();
    const user = userEvent.setup();
    await user.type(
      screen.getByPlaceholderText("Message Arnold"),
      "Show my plan"
    );
    await user.press(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() => {
      expect(fakeArnold.sent).toHaveLength(1);
    });

    await act(async () => {
      await drain();
      fakeArnold.breakStreams(new Error("The request timed out."));
      await drain();
      release();
      await drain();
    });
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);

    expect(screen.queryByText(ERROR_LINE)).toBeNull();
    expect(screen.getByPlaceholderText("Message Arnold").props.value).toBe("");
  });
});
