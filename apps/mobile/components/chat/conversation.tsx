import type {
  ThreadMessage,
  ToolCallMessagePart,
} from "@assistant-ui/react-native";
import { LegendList } from "@legendapp/list/react-native";
import type {
  LegendListProps,
  LegendListRef,
} from "@legendapp/list/react-native";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import { useHeaderHeight } from "expo-router/react-navigation";
import {
  createContext,
  use,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import type {
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ViewStyle,
} from "react-native";
import { useKeyboardHandler } from "react-native-keyboard-controller";
import Animated, {
  createAnimatedComponent,
  useAnimatedProps,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import type { AnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

import { ChatMarkdown } from "@/components/markdown";
import { SymbolImage } from "@/components/symbol-image";

import { TouchableGlass } from "../touchable-glass";
import { KeyboardGestureArea } from "../tw";
import { ArnoldToolCards } from "./cards/arnold-cards";
import { useChatContext } from "./chat-context";
import type { ChatContextValue } from "./chat-context";
import {
  END_THRESHOLD,
  INITIAL_COMPOSER_HEIGHT,
  useConversationEnd,
} from "./follow-end";
import { Message, UserMessageBody } from "./message";
import { messageText } from "./message-text";
import { ArnoldStatusLine } from "./status-line";
import { WorkoutPlanCard } from "./workout-plan-card";
import type { WorkoutPlan } from "./workout-plan-card";

const IS_GLASS = isLiquidGlassAvailable();

/** The list's gutter around its messages. */
const LIST_GUTTER = 16;

/** The room above the gutter: under the glass header, or a gap of its own. */
const TOP_SPACE = IS_GLASS ? 128 : 16;

/**
 * The top space is padding inside the content, never a top `contentInset`:
 * an inset makes the resting offset negative, which LegendList clamps to 0
 * while a scroll it started is pending. With the inset it called
 * `scrollTo(0)` on every scroll event, without end, each one firing
 * `onMomentumScrollEnd`, so React Native's ScrollView
 * counted itself as decelerating and took every touch in the Conversation:
 * no card, starter prompt or link could be tapped (FIT-948).
 */
const LIST_CONTENT_STYLE = {
  padding: LIST_GUTTER,
  paddingBottom: 8,
  paddingTop: TOP_SPACE + LIST_GUTTER,
} as const;

type AnimatableLegendListProps = LegendListProps<ThreadMessage> & {
  ref?: React.Ref<LegendListRef>;
};

/**
 * LegendList exposes a plain methods object through its ref, which Reanimated
 * (4.5+) cannot resolve to a host view. Expose `getAnimatableRef` so the
 * animated wrapper targets the underlying ScrollView instead.
 */
const AnimatableLegendList = ({ ref, ...props }: AnimatableLegendListProps) => {
  const listRef = useRef<LegendListRef>(null);

  useImperativeHandle<LegendListRef | null, LegendListRef | null>(ref, () => {
    const list = listRef.current;

    if (!list) {
      return null;
    }

    return {
      ...list,
      // oxlint-disable-next-line typescript/no-unsafe-return -- LegendList's typed native ref is forwarded unchanged; tsc validates its contract.
      getAnimatableRef: () => list.getNativeScrollRef(),
    };
  }, []);

  return <LegendList {...props} ref={listRef} />;
};

const AnimatedLegendList = createAnimatedComponent(AnimatableLegendList);

const messageKeyExtractor = (item: ThreadMessage) => item.id;

interface ConversationContextValue {
  /** Prompt input reports its measured height through this callback. */
  onPromptInputLayout: (e: LayoutChangeEvent) => void;
  /** Animated style that positions the prompt input above the keyboard. */
  promptInputStyle: AnimatedStyle<ViewStyle>;
  /** Animated style for the scroll-to-bottom button. */
  scrollButtonStyle: AnimatedStyle<ViewStyle>;
  scrollToBottom: () => void;
}

const ConversationCtx = createContext<ConversationContextValue | null>(null);

export const useConversationContext = () => {
  const ctx = use(ConversationCtx);

  if (!ctx) {
    throw new Error(
      "useConversationContext must be used within <Conversation>"
    );
  }

  return ctx;
};

const ConversationMessage = ({
  item,
  isStreaming,
  onOpenAttachment,
  userMessage,
}: {
  item: ThreadMessage;
  /** Arnold is still writing it. */
  isStreaming: boolean;
  onOpenAttachment?: ChatContextValue["onOpenAttachment"];
  userMessage?: ChatContextValue["userMessage"];
}) => {
  if (item.role === "user") {
    return (
      <Message from="user">
        <UserMessageBody
          {...(userMessage?.(item) ?? {
            attachments: [],
            text: messageText(item),
          })}
          onOpenAttachment={onOpenAttachment}
        />
      </Message>
    );
  }

  if (item.role !== "assistant") {
    return null;
  }

  // Each is known by its place: Arnold only ever adds to his message, and the
  // text he's writing is another one with every word.
  const textParts = item.content.flatMap((part, position) =>
    part.type === "text" && part.text
      ? [{ id: `text-${position}`, text: part.text }]
      : []
  );

  // A turn stopped or failed midway leaves its last text cut off.
  const settledState = item.status.type === "incomplete" ? "stopped" : "done";
  const lastTextState = isStreaming ? "writing" : settledState;

  const plans = item.content.filter(
    (part): part is ToolCallMessagePart =>
      part.type === "tool-call" &&
      part.toolName === "display_workout_plan" &&
      part.result !== undefined &&
      !part.isError
  );

  // There's no bubble until Arnold has written something (Figma's `Answering
  // / Stop` frame), nor for an answer stopped before that: Stop says the turn
  // runs, and the status line what he's doing.
  const isEmpty = textParts.length === 0 && plans.length === 0;

  // The same elements while he writes and once he's done, so finishing only
  // takes the cursor away.
  return (
    <>
      {isEmpty ? null : (
        <Message from="assistant">
          {textParts.map((part) => (
            <ChatMarkdown
              key={part.id}
              state={part === textParts.at(-1) ? lastTextState : "done"}
            >
              {part.text}
            </ChatMarkdown>
          ))}
          {plans.map((tool) => {
            // SAFETY: A successful display_workout_plan returns the server's
            // schema-validated WorkoutPlan input unchanged.
            const plan = tool.result as WorkoutPlan;

            return <WorkoutPlanCard key={tool.toolCallId} plan={plan} />;
          })}
        </Message>
      )}
      {/* Arnold's cards: at full width below his bubble, never inside it, so
          no card ever sits inside another. */}
      <ArnoldToolCards
        messageId={item.id}
        parts={item.content.filter(
          (part): part is ToolCallMessagePart => part.type === "tool-call"
        )}
      />
    </>
  );
};

/**
 * Under the last message, his cards included: the status line, so it shows
 * from the moment a message is sent, before Arnold's first event too, until
 * his answer's text streams, then the spacer keeping
 * a short Conversation at the bottom, holding the empty state while there
 * is nothing else to show.
 */
const ConversationFooter = ({
  emptyState,
  onSpacerLayout,
  spacerStyle,
}: {
  emptyState: ReactNode;
  onSpacerLayout: (e: LayoutChangeEvent) => void;
  spacerStyle: AnimatedStyle<ViewStyle>;
}) => {
  const { messages, status } = useChatContext();

  return (
    <>
      {status ? <ArnoldStatusLine status={status} /> : null}
      <Animated.View onLayout={onSpacerLayout} style={spacerStyle}>
        {!messages.length && !status && emptyState}
      </Animated.View>
    </>
  );
};

export const Conversation = ({
  children,
  emptyState,
}: {
  children?: ReactNode;
  /** Shown while there are no messages. */
  emptyState: ReactNode;
}) => {
  const { messages, isGenerating, onOpenAttachment, sendCount, userMessage } =
    useChatContext();

  const listRef = useRef<LegendListRef>(null);
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();

  // -- Keyboard tracking --------------------------------------------------

  const keyboardHeight = useSharedValue(0);
  // Separate value for contentInset that freezes during interactive dismiss
  // to prevent the scroll view from snapping when the user is overscrolled.
  const keyboardHeightForInset = useSharedValue(0);
  // Tracks whether the current keyboard transition originated from an
  // interactive dismiss gesture (vs a programmatic tap-to-open).
  const wasInteractive = useSharedValue(false);

  // -- Layout bookkeeping --------------------------------------------------

  const [composerOffsetHeight, setComposerOffsetHeight] = useState(
    INITIAL_COMPOSER_HEIGHT
  );

  const composerHeight = useSharedValue(INITIAL_COMPOSER_HEIGHT);
  const scrollViewHeight = useSharedValue(0);
  const totalContentHeight = useSharedValue(0);
  const currentFooterHeight = useSharedValue(0);
  const messagesOnlyHeight = useSharedValue(0);

  // -- Auto-scroll ---------------------------------------------------------

  const {
    listHandlers,
    onComposerSettled,
    onContentLaidOut,
    onKeyboardSettled,
    onScrolled,
    onSpacerLayout,
    onViewportLaidOut,
    scrollToBottom,
  } = useConversationEnd({
    // Only the glass header lies over the list.
    headerInset: IS_GLASS ? headerHeight : 0,
    isAnimated: isGenerating,
    listRef,
    safeAreaBottom: insets.bottom,
    sendCount,
  });

  const scrollY = useSharedValue(0);

  const bottomInset = useDerivedValue(() => {
    const keyboard = Math.abs(keyboardHeight.get());

    return composerHeight.get() + Math.max(insets.bottom, keyboard);
  });

  const isAtBottom = useDerivedValue(() => {
    const maxScrollY =
      totalContentHeight.get() - scrollViewHeight.get() + bottomInset.get();

    if (maxScrollY <= 0) {
      return true;
    }

    return maxScrollY - scrollY.get() <= END_THRESHOLD;
  });

  const shouldShowScrollButton = useDerivedValue(() => {
    const maxScrollY =
      totalContentHeight.get() - scrollViewHeight.get() + bottomInset.get();

    if (maxScrollY <= 50) {
      return false;
    }

    return !isAtBottom.get();
  });

  // -- Callbacks -----------------------------------------------------------

  const onScrollViewLayout = useCallback(
    (e: LayoutChangeEvent) => {
      scrollViewHeight.set(e.nativeEvent.layout.height);
      onViewportLaidOut(e.nativeEvent.layout.height);
    },
    [onViewportLaidOut, scrollViewHeight]
  );

  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollY.set(event.nativeEvent.contentOffset.y);
      onScrolled(event);
    },
    [onScrolled, scrollY]
  );

  const onContentSizeChange = useCallback(
    (_width: number, height: number) => {
      totalContentHeight.set(height);
      // Derive message-only height by subtracting the last known footer height.
      // This is stable: when the footer resizes, totalContent changes but
      // messagesOnly stays the same, breaking the feedback loop.
      messagesOnlyHeight.set(height - currentFooterHeight.get());
      onContentLaidOut(height);
    },
    [
      currentFooterHeight,
      messagesOnlyHeight,
      onContentLaidOut,
      totalContentHeight,
    ]
  );

  useKeyboardHandler(
    {
      onEnd: (e) => {
        "worklet";
        const shouldScroll = e.height > 0 && !wasInteractive.get();
        keyboardHeight.set(e.height);
        keyboardHeightForInset.set(withTiming(e.height, { duration: 250 }));
        wasInteractive.set(false);

        scheduleOnRN(onKeyboardSettled, e.height, shouldScroll);
      },
      onInteractive: (e) => {
        "worklet";
        // Only update prompt input position, not contentInset.
        // Changing contentInset during an active gesture causes a jump
        // when the user has overscrolled past the bottom.
        keyboardHeight.set(e.height);
        wasInteractive.set(true);
      },
      onMove: (e) => {
        "worklet";
        keyboardHeight.set(e.height);
        keyboardHeightForInset.set(e.height);
      },
      onStart: (e) => {
        "worklet";

        // Track if keyboard is opening from a tap (not from interactive dismiss)
        if (e.height > 0 && !wasInteractive.get()) {
          wasInteractive.set(false);
        }
      },
    },
    [onKeyboardSettled]
  );

  // -- Animated styles -----------------------------------------------------
  const footerSpacerStyle = useAnimatedStyle(() => {
    const scrollHeight = scrollViewHeight.get();

    if (scrollHeight <= 0) {
      return { height: 0 };
    }

    const keyboard = Math.abs(keyboardHeight.get());
    const bottom = composerHeight.get() + Math.max(insets.bottom, keyboard);
    // The messages' height includes the top space: it's the content's padding.
    const blankSpace = scrollHeight - messagesOnlyHeight.get() - bottom;
    const footerHeight = Math.max(0, blankSpace);

    currentFooterHeight.set(footerHeight);

    return { height: footerHeight };
  });

  const promptInputStyle = useAnimatedStyle(() => ({
    bottom: Math.max(insets.bottom, Math.abs(keyboardHeight.get())),
  }));

  const scrollButtonStyle = useAnimatedStyle(() => ({
    bottom:
      composerHeight.get() +
      Math.max(insets.bottom, Math.abs(keyboardHeight.get())) +
      12,
    opacity: withTiming(shouldShowScrollButton.get() ? 1 : 0, {
      duration: 200,
    }),
    transform: [
      {
        scale: withTiming(shouldShowScrollButton.get() ? 1 : 0.8, {
          duration: 200,
        }),
      },
    ],
  }));

  const listAnimatedProps = useAnimatedProps(() => {
    const keyboard = Math.abs(keyboardHeightForInset.get());
    const bottom = composerHeight.get() + Math.max(insets.bottom, keyboard);

    return {
      contentInset: { bottom, left: 0, right: 0, top: 0 },
      scrollIndicatorInsets: { bottom, left: 0, right: 0, top: 0 },
    };
  });

  const onPromptInputLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const h = e.nativeEvent.layout.height;
      composerHeight.set(h);
      setComposerOffsetHeight(h);
      onComposerSettled(h);
    },
    [composerHeight, onComposerSettled]
  );

  // -- Message rendering ---------------------------------------------------

  const renderItem = useCallback(
    ({ item }: { item: ThreadMessage }) => (
      <ConversationMessage
        isStreaming={isGenerating && item === messages.at(-1)}
        item={item}
        onOpenAttachment={onOpenAttachment}
        userMessage={userMessage}
      />
    ),
    [isGenerating, messages, onOpenAttachment, userMessage]
  );

  // -- Context value -------------------------------------------------------

  const contextValue = useMemo<ConversationContextValue>(
    () => ({
      onPromptInputLayout,
      promptInputStyle,
      scrollButtonStyle,
      scrollToBottom,
    }),
    [onPromptInputLayout, promptInputStyle, scrollButtonStyle, scrollToBottom]
  );

  // -- Render --------------------------------------------------------------

  return (
    <ConversationCtx value={contextValue}>
      <View className="flex-1">
        <KeyboardGestureArea
          className="flex-1"
          interpolator="ios"
          offset={composerOffsetHeight}
          showOnSwipeUp
        >
          <AnimatedLegendList
            {...listHandlers}
            animatedProps={listAnimatedProps}
            automaticallyAdjustsScrollIndicatorInsets={false}
            contentContainerStyle={LIST_CONTENT_STYLE}
            data={messages}
            estimatedItemSize={80}
            extraData={isGenerating}
            keyboardDismissMode="interactive"
            // A tap on a sent photo opens it with the composer focused: the
            // default ("never") swallowed it to dismiss the keyboard.
            keyboardShouldPersistTaps="handled"
            keyExtractor={messageKeyExtractor}
            ListFooterComponent={
              <ConversationFooter
                emptyState={emptyState}
                onSpacerLayout={onSpacerLayout}
                spacerStyle={footerSpacerStyle}
              />
            }
            maintainVisibleContentPosition
            onContentSizeChange={onContentSizeChange}
            onLayout={onScrollViewLayout}
            onScroll={onScroll}
            recycleItems={false}
            ref={listRef}
            renderItem={renderItem}
            scrollEventThrottle={16}
          />
        </KeyboardGestureArea>

        {children}
      </View>
    </ConversationCtx>
  );
};

export const ConversationScrollButton = () => {
  const { scrollToBottom, scrollButtonStyle } = useConversationContext();
  const { t } = useTranslation();

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[{ position: "absolute", right: 16 }, scrollButtonStyle]}
    >
      <TouchableGlass
        accessibilityLabel={t("arnold.scrollToLatest")}
        accessibilityRole="button"
        accessible
        className="h-10 w-10 items-center justify-center rounded-full"
        hitSlop={8}
        onPress={scrollToBottom}
      >
        <SymbolImage
          className="text-footnote text-muted-foreground dark:text-muted-foreground mt-1"
          name="chevron.down"
          sfEffect={{ effect: "wiggle", repeat: -1 }}
        />
      </TouchableGlass>
    </Animated.View>
  );
};
