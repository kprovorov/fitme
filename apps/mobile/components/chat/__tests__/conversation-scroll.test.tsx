import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { act, render } from "@testing-library/react-native";
import { HeaderHeightContext } from "expo-router/react-navigation";
import type { ReactElement, ReactNode, Ref } from "react";
import type { LayoutChangeEvent, NativeScrollEvent } from "react-native";

import { ChatProvider } from "../chat-context";
import type { ChatContextValue } from "../chat-context";
import { Conversation } from "../conversation";
import { createStreamingStore } from "../streaming-store";

interface ListProps {
  animatedProps: {
    contentInset: { top: number };
  };
  contentContainerStyle: { paddingTop: number };
  ListFooterComponent: ReactElement<{
    onSpacerLayout: (event: LayoutChangeEvent) => void;
  }>;
  onContentSizeChange: (width: number, height: number) => void;
  onLayout: (event: LayoutChangeEvent) => void;
  onReady: () => void;
  onScrollBeginDrag: () => void;
  onScrollEndDrag: (event: { nativeEvent: NativeScrollEvent }) => void;
  ref?: Ref<unknown>;
}

const listProps: ListProps[] = [];
const mockScrollToEnd = jest.fn();
const mockReportContentInset = jest.fn();

jest.mock("@legendapp/list/react-native", () => {
  const { useImperativeHandle } =
    jest.requireActual<typeof import("react")>("react");

  return {
    LegendList: ({ ref, ...props }: ListProps) => {
      listProps.push(props);
      useImperativeHandle(ref, () => ({
        reportContentInset: mockReportContentInset,
        scrollToEnd: mockScrollToEnd,
      }));

      return props.ListFooterComponent;
    },
  };
});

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

interface KeyboardHandler {
  onEnd: (event: { height: number }) => void;
}

const mockKeyboardHandlers: KeyboardHandler[] = [];

jest.mock("react-native-keyboard-controller", () => ({
  useKeyboardHandler: (handler: KeyboardHandler) => {
    mockKeyboardHandlers.push(handler);
  },
}));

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
  sendCount: 0,
  setInput: () => undefined,
  streamingStore: createStreamingStore(),
};

const conversation = (sendCount: number) => (
  <ChatProvider value={{ ...chat, sendCount }}>
    <Conversation emptyState={null} />
  </ChatProvider>
);

const layoutOf = (height: number) =>
  // SAFETY: the Conversation reads the height alone.
  ({
    nativeEvent: { layout: { height, width: 400, x: 0, y: 0 } },
  }) as LayoutChangeEvent;

/** Lays the list out: its messages, and the spacer filling what they leave. */
const layOut = async (messages: number, spacer: number) => {
  const props = listProps.at(-1);

  await act(() => {
    props?.onLayout(layoutOf(800));
    props?.ListFooterComponent.props.onSpacerLayout(layoutOf(spacer));
    props?.onContentSizeChange(400, messages + spacer);
  });
};

beforeEach(() => {
  listProps.length = 0;
  mockKeyboardHandlers.length = 0;
});

describe("the Conversation's list", () => {
  // Its end is the native scroll view's: over the composer (68) and the safe
  // area (34). A list that thinks otherwise never finishes a scroll to it, and
  // takes every tap meanwhile (FIT-948).
  it("is told what covers its end", async () => {
    await render(conversation(0));

    expect(mockReportContentInset).toHaveBeenLastCalledWith({ bottom: 102 });
  });

  it("goes to its end once for each message sent", async () => {
    const { rerender } = await render(conversation(0));
    await layOut(2000, 0);

    expect(mockScrollToEnd).not.toHaveBeenCalledWith({ animated: true });

    await rerender(conversation(1));
    await rerender(conversation(1));

    expect(mockScrollToEnd.mock.calls).toEqual([[{ animated: true }]]);
  });

  it("doesn't move a short Conversation when a message is sent", async () => {
    const { rerender } = await render(conversation(0));
    await layOut(300, 398);
    await rerender(conversation(1));

    expect(mockScrollToEnd).not.toHaveBeenCalled();
  });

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

// Measured on an iPhone 18 Pro (iOS 27.2): an 874 pt list resting at offset
// -116, the header's height. Jest lays nothing out, so these hold the decision
// alone (FIT-1436).
describe("the end of a Conversation that nearly fills the screen", () => {
  const HEADER = 116;
  const VIEWPORT = 874;
  const KEYBOARD = 328;
  /** The composer over the safe area, then over the keyboard. */
  const COVERED = 102;
  const COVERED_BY_KEYBOARD = 68 + KEYBOARD;

  const settle = (update: () => void) =>
    act(() => {
      update();
      jest.advanceTimersByTime(20);
    });

  /** The messages' height leaves `room` over what covers the end. */
  const layOutLeaving = (room: number, covered: number) =>
    settle(() => {
      const props = listProps.at(-1);
      const content = VIEWPORT - covered;
      const spacer = Math.max(0, room);

      props?.onLayout(layoutOf(VIEWPORT));
      props?.ListFooterComponent.props.onSpacerLayout(layoutOf(spacer));
      props?.onContentSizeChange(402, content - room + spacer);
    });

  const settleKeyboard = (height: number) =>
    settle(() => mockKeyboardHandlers.at(-1)?.onEnd({ height }));

  const open = async (headerHeight = HEADER) => {
    await render(
      <HeaderHeightContext value={headerHeight}>
        {conversation(0)}
      </HeaderHeightContext>
    );
    await settle(() => listProps.at(-1)?.onReady());
    // Ready before anything is laid out, which only happens here.
    mockScrollToEnd.mockClear();
  };

  const drag = (y: number) =>
    settle(() => {
      const props = listProps.at(-1);

      props?.onScrollBeginDrag();
      props?.onScrollEndDrag({
        nativeEvent: {
          contentInset: { bottom: COVERED, left: 0, right: 0, top: 0 },
          contentOffset: { x: 0, y },
          contentSize: { height: VIEWPORT - COVERED, width: 402 },
          layoutMeasurement: { height: VIEWPORT, width: 402 },
          targetContentOffset: { x: 0, y: -HEADER },
          zoomScale: 1,
        },
      });
    });

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([
    { room: 225, scrolls: false },
    { room: 125, scrolls: false },
    { room: HEADER, scrolls: false },
    { room: HEADER - 1, scrolls: true },
    { room: 104, scrolls: true },
    { room: 62, scrolls: true },
    { room: 0, scrolls: true },
    { room: -1, scrolls: true },
  ])(
    "with $room pt left under the header, goes to its end: $scrolls",
    async ({ room, scrolls }) => {
      await open();
      await settleKeyboard(KEYBOARD);
      mockScrollToEnd.mockClear();
      await layOutLeaving(room, COVERED_BY_KEYBOARD);

      expect(mockScrollToEnd).toHaveBeenCalledTimes(scrolls ? 1 : 0);
    }
  );

  it("goes by what fits with the keyboard closed too", async () => {
    await open();
    await layOutLeaving(139, COVERED);

    expect(mockScrollToEnd).not.toHaveBeenCalled();

    await layOutLeaving(39, COVERED);

    expect(mockScrollToEnd).toHaveBeenCalledTimes(1);
  });

  it("fits down to the composer where no header lies over the list", async () => {
    await open(0);
    await layOutLeaving(0, COVERED);

    expect(mockScrollToEnd).not.toHaveBeenCalled();
  });

  it("comes back to its end after a drag down, with nothing further up to read", async () => {
    await open();
    await layOutLeaving(39, COVERED);
    mockScrollToEnd.mockClear();
    await drag(-151);

    expect(mockScrollToEnd.mock.calls).toEqual([[{ animated: true }]]);
  });

  it("stays where the User dragged it when there is more to read", async () => {
    await open();
    await layOutLeaving(-400, COVERED);
    mockScrollToEnd.mockClear();
    await drag(-100);
    await layOutLeaving(-420, COVERED);

    expect(mockScrollToEnd).not.toHaveBeenCalled();
  });

  it("comes back to its end once a drag has taken the keyboard away", async () => {
    await open();
    await settleKeyboard(KEYBOARD);
    await layOutLeaving(
      39 - (COVERED_BY_KEYBOARD - COVERED),
      COVERED_BY_KEYBOARD
    );
    await drag(-100);
    mockScrollToEnd.mockClear();
    await settleKeyboard(0);

    expect(mockScrollToEnd.mock.calls).toEqual([[{ animated: true }]]);
  });
});
