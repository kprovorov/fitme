import { describe, expect, it, jest } from "@jest/globals";
import { render } from "@testing-library/react-native";
import type { ReactNode } from "react";

import { ChatProvider } from "../chat-context";
import type { ChatContextValue } from "../chat-context";
import { Conversation } from "../conversation";
import { createStreamingStore } from "../streaming-store";

interface ListProps {
  animatedProps: {
    contentInset: { top: number };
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

// Every read of a shared value outside a worklet. The list is a stand-in that
// calls none of its callbacks, so what's left is React rendering.
const mockRenderReads: unknown[] = [];

// The animated props worked out once, as their worklet would on the UI thread.
jest.mock("react-native-reanimated", () => {
  const { View } =
    jest.requireActual<typeof import("react-native")>("react-native");

  let isInWorklet = false;

  const runWorklet = <T,>(worklet: () => T): T => {
    isInWorklet = true;
    const result = worklet();
    isInWorklet = false;

    return result;
  };

  const sharedValue = <T,>(value: T) => {
    const read = () => {
      if (!isInWorklet) {
        mockRenderReads.push(value);
      }

      return value;
    };

    return {
      get: read,
      set: () => undefined,
      get value() {
        return read();
      },
    };
  };

  return {
    __esModule: true,
    createAnimatedComponent: <T,>(component: T) => component,
    default: { View },
    useAnimatedProps: runWorklet,
    useAnimatedStyle: () => ({}),
    useDerivedValue: (worklet: () => unknown) =>
      sharedValue(runWorklet(worklet)),
    useSharedValue: sharedValue,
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
  // Jest can't drive UIKit's scroll view, so this holds the layout that keeps
  // the resting offset at 0: why it matters is in conversation.tsx (FIT-948).
  it("keeps the room above the first message inside its content, never as a top inset", async () => {
    listProps.length = 0;

    await render(
      <ChatProvider value={chat}>
        <Conversation emptyState={null} />
      </ChatProvider>
    );

    const props = listProps.at(-1);

    expect(props?.animatedProps.contentInset.top).toBe(0);
    expect(props?.contentContainerStyle.paddingTop).toBeGreaterThan(0);
  });

  // The React Compiler turns a `.value` read in a plain callback into a read on
  // every render, which `.get()` avoids. Reanimated warns about each one, and
  // every streamed chunk renders the Conversation again (FIT-1258).
  it("reads no shared value while React renders it", async () => {
    mockRenderReads.length = 0;

    await render(
      <ChatProvider value={chat}>
        <Conversation emptyState={null} />
      </ChatProvider>
    );

    expect(mockRenderReads).toEqual([]);
  });
});
