import type { LegendListRef } from "@legendapp/list/react-native";
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";
import { AccessibilityInfo } from "react-native";
import type { LayoutChangeEvent, NativeScrollEvent } from "react-native";

/** Within this many points of its end, the Conversation is at its end. */
export const END_THRESHOLD = 50;

/** What following reads of a scroll event. */
interface ScrollEvent {
  nativeEvent: NativeScrollEvent;
}

/** How far the offset `y` is from the end, over the composer and keyboard. */
const distanceFromEnd = (event: NativeScrollEvent, y: number) =>
  event.contentSize.height +
  event.contentInset.bottom -
  event.layoutMeasurement.height -
  y;

/** Whether VoiceOver or TalkBack is on, read by the scroll handler. */
const useScreenReaderRef = () => {
  const isOnRef = useRef(false);

  useEffect(() => {
    const read = async () => {
      isOnRef.current = await AccessibilityInfo.isScreenReaderEnabled();
    };

    read().catch(() => undefined);

    const subscription = AccessibilityInfo.addEventListener(
      "screenReaderChanged",
      (isOn) => {
        isOnRef.current = isOn;
      }
    );

    return () => subscription.remove();
  }, []);

  return isOnRef;
};

/**
 * Keeps the Conversation at its end while it's followed: from opening, until
 * the User scrolls away, and again once they are back at the end or `follow`
 * is called (a message sent, the scroll-to-latest button).
 *
 * Following is what the User last did, never worked out from where the list is
 * as its content grows: a Conversation just opened, or a message sent while
 * scrolled up, isn't at the end yet (FIT-1423). LegendList's own
 * `maintainScrollAtEnd` isn't used for the same reason: when a card above
 * settles at another height, the list moves its offset to make up for it and
 * then takes that for the User scrolling away, so a Conversation opened short
 * of its last message every few launches.
 */
export const useFollowEnd = ({
  isAnimated,
  isShort,
  listRef,
}: {
  /** Glide to the end (an answer streaming) rather than jump to it. */
  isAnimated: boolean;
  /**
   * Everything fits between the header and the composer, so there's no end to
   * go to: a short Conversation rests under the header, where iOS puts it at
   * an offset below 0, and any scroll would move it up from there.
   */
  isShort: () => boolean;
  listRef: RefObject<Pick<LegendListRef, "scrollToEnd"> | null>;
}) => {
  const isFollowingRef = useRef(true);
  // Until the list has placed its first messages, the placement is its own.
  const isReadyRef = useRef(false);
  // A finger is down: the list is the User's, whether or not they drag it.
  const isTouchedRef = useRef(false);
  // The end moved meanwhile.
  const isScrollOwedRef = useRef(false);
  // A drag was let go with no target offset, so where its momentum ends says.
  const isMomentumPendingRef = useRef(false);
  const frameRef = useRef<number | null>(null);
  const lastEventRef = useRef<NativeScrollEvent | null>(null);
  const isScreenReaderOnRef = useScreenReaderRef();
  const isAnimatedRef = useRef(isAnimated);

  useEffect(() => {
    isAnimatedRef.current = isAnimated;
  }, [isAnimated]);

  useEffect(
    () => () => {
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current);
      }
    },
    []
  );

  /** Something moved the end: back to it, when it's followed. */
  const onEndMoved = useCallback(() => {
    if (
      !(isFollowingRef.current && isReadyRef.current) ||
      frameRef.current !== null
    ) {
      return;
    }

    // Once a frame, however many rows changed height in it.
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;

      if (isTouchedRef.current) {
        isScrollOwedRef.current = true;

        return;
      }

      if (isFollowingRef.current && !isShort()) {
        void listRef.current?.scrollToEnd({ animated: isAnimatedRef.current });
      }
    });
  }, [isShort, listRef]);

  const onReady = useCallback(() => {
    isReadyRef.current = true;
    onEndMoved();
  }, [onEndMoved]);

  /** Goes to the end and follows it, wherever the list was scrolled to. */
  const follow = useCallback(
    ({ evenIfShort = false }: { evenIfShort?: boolean } = {}) => {
      isFollowingRef.current = true;
      isMomentumPendingRef.current = false;
      // Should a touch ever end unheard, following isn't held up past this.
      isTouchedRef.current = false;

      if (evenIfShort || !isShort()) {
        void listRef.current?.scrollToEnd({ animated: true });
      }
    },
    [isShort, listRef]
  );

  const release = useCallback(() => {
    isFollowingRef.current = false;
    isMomentumPendingRef.current = false;
  }, []);

  /**
   * Following waits for a finger to lift. A scroll sent as the User starts to
   * drag reaches the native list after the drag has begun, and carries it back
   * to the end from under them.
   */
  const onTouchStart = useCallback(() => {
    isTouchedRef.current = true;
  }, []);

  // A drag takes the touch over, which ends it here too: by the next frame it
  // has released the list.
  const onTouchEnd = useCallback(() => {
    isTouchedRef.current = false;

    if (isScrollOwedRef.current) {
      isScrollOwedRef.current = false;
      onEndMoved();
    }
  }, [onEndMoved]);

  const followIfAtEnd = useCallback((event: NativeScrollEvent, y: number) => {
    if (distanceFromEnd(event, y) <= END_THRESHOLD) {
      isFollowingRef.current = true;
    }
  }, []);

  /** A drag let go at the end, or flicked to land there, follows it again. */
  const onDragEnd = useCallback(
    ({ nativeEvent }: ScrollEvent) => {
      const target = nativeEvent.targetContentOffset;

      isMomentumPendingRef.current = target === undefined;
      followIfAtEnd(nativeEvent, (target ?? nativeEvent.contentOffset).y);
    },
    [followIfAtEnd]
  );

  /**
   * The list's own scrolls end here too, so it only counts for a drag that
   * didn't say where it would land, and for a screen reader, which has none.
   */
  const onMomentumEnd = useCallback(
    ({ nativeEvent }: ScrollEvent) => {
      if (isMomentumPendingRef.current || isScreenReaderOnRef.current) {
        isMomentumPendingRef.current = false;
        followIfAtEnd(nativeEvent, nativeEvent.contentOffset.y);
      }
    },
    [followIfAtEnd, isScreenReaderOnRef]
  );

  /**
   * A screen reader scrolls with no drag to tell it by. With one on, an offset
   * going up while nothing changed height is the User reading back.
   */
  const onScrolled = useCallback(
    ({ nativeEvent }: ScrollEvent) => {
      const last = lastEventRef.current;
      lastEventRef.current = nativeEvent;

      if (
        isScreenReaderOnRef.current &&
        last?.contentSize.height === nativeEvent.contentSize.height &&
        last.contentInset.bottom === nativeEvent.contentInset.bottom &&
        nativeEvent.contentOffset.y < last.contentOffset.y &&
        distanceFromEnd(nativeEvent, nativeEvent.contentOffset.y) >
          END_THRESHOLD
      ) {
        release();
      }
    },
    [isScreenReaderOnRef, release]
  );

  return {
    follow,
    onDragEnd,
    onEndMoved,
    onMomentumEnd,
    onReady,
    onScrolled,
    onTouchEnd,
    onTouchStart,
    release,
  };
};

/** The composer's height before it's measured. */
export const INITIAL_COMPOSER_HEIGHT = 68;

/**
 * Where the Conversation's end is, and keeping to it (`useFollowEnd`): what
 * covers it, whether there's more than fits over that, and the message sent
 * that brings the list to it.
 */
export const useConversationEnd = ({
  headerInset,
  isAnimated,
  listRef,
  safeAreaBottom,
  sendCount,
}: {
  /**
   * How far iOS moves the list down at rest to clear the header it scrolls
   * under: its resting offset is this much below 0. 0 where the header takes
   * its own room.
   */
  headerInset: number;
  isAnimated: boolean;
  listRef: RefObject<LegendListRef | null>;
  safeAreaBottom: number;
  sendCount: number;
}) => {
  // Each as last laid out or settled.
  const heightsRef = useRef({
    composer: INITIAL_COMPOSER_HEIGHT,
    content: 0,
    keyboard: 0,
    spacer: 0,
    viewport: 0,
  });

  /** The height covering the end: the composer over what's under it. */
  const getEndInset = useCallback(() => {
    const { composer, keyboard } = heightsRef.current;

    return composer + Math.max(safeAreaBottom, keyboard);
  }, [safeAreaBottom]);

  /**
   * The room the messages leave over the composer with the list at offset 0,
   * below 0 when they don't fit. Without the spacer, which fills the room a
   * short Conversation leaves and catches up with it a frame late.
   */
  const getRoomLeft = useCallback(() => {
    const { content, spacer, viewport } = heightsRef.current;

    return viewport - getEndInset() - (content - spacer);
  }, [getEndInset]);

  // At rest the messages start `headerInset` lower than at offset 0: with less
  // room left than that, their end is behind the composer (FIT-1436).
  const isShort = useCallback(
    () => getRoomLeft() >= headerInset,
    [getRoomLeft, headerInset]
  );

  const {
    follow,
    onDragEnd,
    onEndMoved,
    onMomentumEnd,
    onReady,
    onScrolled,
    onTouchEnd,
    onTouchStart,
    release,
  } = useFollowEnd({ isAnimated, isShort, listRef });

  /**
   * With the whole Conversation in view at its end there's nothing to read
   * further up, so the User can't have scrolled away from it: a drag down, or
   * the one that takes the keyboard away, only left the end behind the
   * composer.
   */
  const followIfAllFits = useCallback(() => {
    if (getRoomLeft() >= 0) {
      follow();
    }
  }, [follow, getRoomLeft]);

  const onScrollEndDrag = useCallback(
    (event: ScrollEvent) => {
      onDragEnd(event);
      followIfAllFits();
    },
    [followIfAllFits, onDragEnd]
  );

  // The list only sees the `contentInset` of its first render, since
  // Reanimated then sets it on the native view, so it's told each one that
  // settles. Its end and the native one must agree, or a scroll to it never
  // finishes and the list takes every tap (FIT-948).
  const reportEndInset = useCallback(() => {
    listRef.current?.reportContentInset({ bottom: getEndInset() });
    onEndMoved();
  }, [getEndInset, listRef, onEndMoved]);

  // Again whenever the header's height settles, since what fits depends on it.
  useLayoutEffect(reportEndInset, [reportEndInset]);

  // Whatever the User sends (typed, a starter prompt, a request another
  // screen handed over) brings the Conversation to it, wherever it was
  // scrolled to, and the list follows the answer from there.
  const seenSendCountRef = useRef(sendCount);

  useEffect(() => {
    if (sendCount !== seenSendCountRef.current) {
      seenSendCountRef.current = sendCount;
      follow();
    }
  }, [follow, sendCount]);

  const onComposerSettled = useCallback(
    (height: number) => {
      heightsRef.current.composer = height;
      reportEndInset();
    },
    [reportEndInset]
  );

  const onKeyboardSettled = useCallback(
    (height: number, shouldScroll: boolean) => {
      heightsRef.current.keyboard = height;
      // Before the scroll, which goes to the end the list knows.
      reportEndInset();

      if (shouldScroll) {
        // A short Conversation too: it moves up under the header, out of the
        // way of the keyboard.
        follow({ evenIfShort: true });
      } else {
        followIfAllFits();
      }
    },
    [follow, followIfAllFits, reportEndInset]
  );

  const onContentLaidOut = useCallback(
    (height: number) => {
      heightsRef.current.content = height;
      onEndMoved();
    },
    [onEndMoved]
  );

  const onSpacerLayout = useCallback((event: LayoutChangeEvent) => {
    heightsRef.current.spacer = event.nativeEvent.layout.height;
  }, []);

  const onViewportLaidOut = useCallback((height: number) => {
    heightsRef.current.viewport = height;
  }, []);

  const scrollToBottom = useCallback(() => follow(), [follow]);

  return {
    /** The list's own props. */
    listHandlers: {
      onMomentumScrollEnd: onMomentumEnd,
      onReady,
      onScrollBeginDrag: release,
      onScrollEndDrag,
      onScrollToTop: release,
      onTouchCancel: onTouchEnd,
      onTouchEnd,
      onTouchStart,
    },
    onComposerSettled,
    onContentLaidOut,
    onKeyboardSettled,
    onScrolled,
    onSpacerLayout,
    onViewportLaidOut,
    scrollToBottom,
  };
};
