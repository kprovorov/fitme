import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import type { LegendListRef } from "@legendapp/list/react-native";
import { act, renderHook } from "@testing-library/react-native";
import { AccessibilityInfo } from "react-native";
import type { NativeScrollEvent } from "react-native";

import { useFollowEnd } from "../follow-end";

/** Rows the end is far below: its offset is 2000 - 800 + 100 = 1300. */
const CONTENT = 2000;
const VIEWPORT = 800;
const COVERED = 100;
const END = CONTENT - VIEWPORT + COVERED;

const scrollToEnd = jest.fn<LegendListRef["scrollToEnd"]>();

const isScreenReaderEnabled = jest.spyOn(
  AccessibilityInfo,
  "isScreenReaderEnabled"
);

const scrollEvent = (
  y: number,
  { content = CONTENT, target }: { content?: number; target?: number } = {}
): { nativeEvent: NativeScrollEvent } => ({
  nativeEvent: {
    contentInset: { bottom: COVERED, left: 0, right: 0, top: 0 },
    contentOffset: { x: 0, y },
    contentSize: { height: content, width: 400 },
    layoutMeasurement: { height: VIEWPORT, width: 400 },
    targetContentOffset: target === undefined ? undefined : { x: 0, y: target },
    zoomScale: 1,
  },
});

const nextFrame = () => {
  jest.advanceTimersByTime(20);
};

/** A Conversation the list has placed, with nothing scrolled since. */
const openConversation = async ({
  isAnimated = false,
  isShort = false,
}: { isAnimated?: boolean; isShort?: boolean } = {}) => {
  const listRef = { current: { scrollToEnd } };

  const { result } = await renderHook(() =>
    useFollowEnd({ isAnimated, isShort: () => isShort, listRef })
  );

  // The screen reader's answer.
  await act(async () => {
    await Promise.resolve();
  });
  result.current.onReady();
  nextFrame();

  return result.current;
};

beforeEach(() => {
  jest.useFakeTimers();
  scrollToEnd.mockResolvedValue(undefined);
  isScreenReaderEnabled.mockResolvedValue(false);
});

afterEach(() => {
  jest.useRealTimers();
});

describe("following the Conversation's end", () => {
  it("opens at the end, at once, and stays there as its cards change height", async () => {
    const end = await openConversation();

    expect(scrollToEnd.mock.calls).toEqual([[{ animated: false }]]);

    // Two rows in one frame are one scroll.
    end.onEndMoved();
    end.onEndMoved();
    nextFrame();

    expect(scrollToEnd).toHaveBeenCalledTimes(2);
  });

  it("keeps following when the list moves its own offset away from the end", async () => {
    const end = await openConversation();
    scrollToEnd.mockClear();

    // LegendList makes up for a card above that shrank, with no drag.
    end.onScrolled(scrollEvent(END));
    end.onScrolled(scrollEvent(END - 116));
    end.onMomentumEnd(scrollEvent(END - 116));
    end.onEndMoved();
    nextFrame();

    expect(scrollToEnd).toHaveBeenCalledTimes(1);
  });

  it("leaves the list alone while the User has scrolled up, until they are back at the end", async () => {
    const end = await openConversation({ isAnimated: true });
    scrollToEnd.mockClear();

    end.release();
    end.onDragEnd(scrollEvent(END - 400));
    end.onEndMoved();
    nextFrame();

    expect(scrollToEnd).not.toHaveBeenCalled();

    end.onDragEnd(scrollEvent(END - 10));
    end.onEndMoved();
    nextFrame();

    expect(scrollToEnd.mock.calls).toEqual([[{ animated: true }]]);
  });

  it("judges a flick by where it will land, not where the finger left it", async () => {
    const end = await openConversation();
    scrollToEnd.mockClear();

    end.release();
    end.onDragEnd(scrollEvent(END - 20, { target: END - 900 }));
    end.onEndMoved();
    nextFrame();

    expect(scrollToEnd).not.toHaveBeenCalled();
  });

  it("isn't followed again by its own scroll ending after the User let go", async () => {
    const end = await openConversation({ isAnimated: true });
    scrollToEnd.mockClear();

    // Sent just before the drag began, it carries the list over the drag.
    end.release();
    end.onDragEnd(scrollEvent(END - 86, { target: END - 344 }));
    end.onMomentumEnd(scrollEvent(END));
    end.onEndMoved();
    nextFrame();

    expect(scrollToEnd).not.toHaveBeenCalled();
  });

  it("follows again where a drag's momentum ends, when it didn't say where", async () => {
    const end = await openConversation();
    scrollToEnd.mockClear();

    end.release();
    end.onDragEnd(scrollEvent(END - 300));
    end.onMomentumEnd(scrollEvent(END));
    end.onEndMoved();
    nextFrame();

    expect(scrollToEnd).toHaveBeenCalledTimes(1);
  });

  it("waits for a finger to lift, and stays released if that was a drag", async () => {
    const end = await openConversation();
    scrollToEnd.mockClear();

    // A tap with nothing moving scrolls nothing.
    end.onTouchStart();
    end.onTouchEnd();
    nextFrame();
    end.onTouchStart();
    end.onEndMoved();
    nextFrame();

    expect(scrollToEnd).not.toHaveBeenCalled();

    // The end moved while it was down.
    end.onTouchEnd();
    nextFrame();

    expect(scrollToEnd).toHaveBeenCalledTimes(1);

    // A drag takes the touch over in the same frame.
    end.onTouchStart();
    end.onEndMoved();
    nextFrame();
    end.onTouchEnd();
    end.release();
    nextFrame();

    expect(scrollToEnd).toHaveBeenCalledTimes(1);
  });

  it("goes to the end and follows it again when asked to, wherever it was", async () => {
    const end = await openConversation();
    scrollToEnd.mockClear();

    end.release();
    end.onTouchStart();
    end.follow();

    expect(scrollToEnd.mock.calls).toEqual([[{ animated: true }]]);

    end.onEndMoved();
    nextFrame();

    expect(scrollToEnd).toHaveBeenCalledTimes(2);
  });

  it("never moves a short Conversation, but for the keyboard", async () => {
    const end = await openConversation({ isShort: true });
    end.onEndMoved();
    nextFrame();
    end.follow();

    expect(scrollToEnd).not.toHaveBeenCalled();

    end.follow({ evenIfShort: true });

    expect(scrollToEnd).toHaveBeenCalledTimes(1);
  });

  it("lets a screen reader scroll back, which it does with no drag", async () => {
    isScreenReaderEnabled.mockResolvedValue(true);
    const end = await openConversation();
    scrollToEnd.mockClear();

    end.onScrolled(scrollEvent(END));
    end.onScrolled(scrollEvent(END - 600));
    end.onEndMoved();
    nextFrame();

    expect(scrollToEnd).not.toHaveBeenCalled();
  });

  it("isn't released by an answer growing under a screen reader", async () => {
    isScreenReaderEnabled.mockResolvedValue(true);
    const end = await openConversation();
    scrollToEnd.mockClear();

    end.onScrolled(scrollEvent(END));
    end.onScrolled(scrollEvent(END - 5, { content: CONTENT + 200 }));
    end.onEndMoved();
    nextFrame();

    expect(scrollToEnd).toHaveBeenCalledTimes(1);
  });
});
