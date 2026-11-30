import { describe, expect, it, jest } from "@jest/globals";
import { render } from "@testing-library/react-native";
import type { ReactNode } from "react";

import { ChatProvider } from "../chat-context";
import type { ChatContextValue } from "../chat-context";
import { Conversation } from "../conversation";
import { createStreamingStore } from "../streaming-store";

interface ListProps {
  animatedProps: {
    contentInset: { bottom: number; top: number };
  };
  contentContainerStyle: { paddingTop: number };
  ListFooterComponent: ReactNode;
}

const listProps: ListProps[] = [];

jest.mock("@legendapp/list/react-native", () => ({
  LegendList: (props: ListProps) => {
    listProps.push(props);

    return props.ListFooterComponent;
  },
}));

// The animated props worked out once, as their worklet would on the UI thread.
jest.mock("react-native-reanimated", () => {
  const { View } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return {
    __esModule: true,
    createAnimatedComponent: <T,>(component: T) => component,
    default: { View },
    useAnimatedProps: (worklet: () => unknown) => worklet(),
    useAnimatedStyle: () => ({}),
    useDerivedValue: (worklet: () => unknown) => ({ value: worklet() }),
    useSharedValue: <T,>(value: T) => ({
      set: () => undefined,
      value,
    }),
    withTiming: <T,>(value: T) => value,
  };
});

jest.mock("react-native-keyboard-controller", () =>
  jest.requireActual("react-native-keyboard-controller/jest")
);

jest.mock("react-native-worklets", () =>
  jest.requireActual("react-native-worklets/lib/module/mock")
);

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 34, left: 0, right: 0, top: 59 }),
}));

jest.mock("expo-glass-effect", () => ({
  isLiquidGlassAvailable: () => true,
}));

jest.mock("~/components/tw", () => ({
  KeyboardGestureArea: ({ children }: { children: ReactNode }) => children,
}));

jest.mock("~/components/touchable-glass", () => ({
  TouchableGlass: () => null,
}));

jest.mock("~/components/symbol-image", () => ({ SymbolImage: () => null }));

jest.mock("../cards/arnold-cards", () => ({ ArnoldToolCards: () => null }));

jest.mock("../message", () => ({
  Message: () => null,
  MessageResponse: () => null,
  UserMessageBody: () => null,
}));

jest.mock("../workout-plan-card", () => ({ WorkoutPlanCard: () => null }));

jest.mock("../streaming-message", () => ({
  StreamingAnswer: () => null,
  StreamingStatus: () => null,
}));

const chat: ChatContextValue = {
  input: "",
  isGenerating: false,
  messages: [],
  onSend: () => undefined,
  onStop: () => undefined,
  setInput: () => undefined,
  streamingStore: createStreamingStore(),
};

describe("the Conversation's list", () => {
  // A top contentInset made the list's resting offset negative, which
  // LegendList clamps to 0 while a scroll it started is pending: the two
  // fought forever, and React Native's ScrollView, seeing a momentum end on
  // every frame, took every touch, so nothing in the Conversation could be
  // tapped (FIT-948). Jest can't drive UIKit's scroll view, so this holds
  // the layout that keeps the offset at 0 or above.
  it("keeps the room above the first message inside its content, never as a top inset", async () => {
    listProps.length = 0;

    await render(
      <ChatProvider value={chat}>
        <Conversation emptyState={null} />
      </ChatProvider>
    );

    const props = listProps.at(-1);

    expect(props?.animatedProps.contentInset.top).toBe(0);
    // The glass header's height plus the gutter.
    expect(props?.contentContainerStyle.paddingTop).toBe(144);
    // The composer and the home indicator stay an inset at the bottom.
    expect(props?.animatedProps.contentInset.bottom).toBe(68 + 34);
  });
});
