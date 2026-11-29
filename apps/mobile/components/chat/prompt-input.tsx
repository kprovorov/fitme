import { BlurView } from "expo-blur";
import {
  GlassContainer,
  GlassView,
  isLiquidGlassAvailable,
} from "expo-glass-effect";
import { useCallback, useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Pressable,
  Text,
  TextInput,
  View,
} from "react-native";
import type { TextInputInstance } from "react-native";
import Animated, {
  createAnimatedComponent,
  FadeIn,
  FadeOut,
} from "react-native-reanimated";
import { ScopedVariables, useCSSVariable, withUniwind } from "uniwind";

import { SymbolImage } from "@/components/symbol-image";
import { TouchableGlass } from "@/components/touchable-glass";
import { Image } from "@/components/tw";
import { Button } from "~/components/ui/button";
import { MAX_ATTACHMENTS_PER_CONVERSATION } from "~/hooks/arnold-attachments";
import { cn } from "~/lib/utils";

import { useChatContext } from "./chat-context";
import type { ChatAttachment } from "./chat-context";
import { useConversationContext } from "./conversation";

const AnimatedGlassContainer = withUniwind(
  createAnimatedComponent(GlassContainer)
);

// Auto-mapping treats glassEffectStyle as a ViewStyle and turns it into an
// array. Map only the actual style prop so Expo receives its material enum.
const StyledGlassView = withUniwind(GlassView, {
  style: { fromClassName: "className" },
});

const StyledBlurView = withUniwind(BlurView);

const PromptInputError = ({ message }: { message: string }) => (
  <Animated.View className="px-3 pb-2" entering={FadeIn.duration(200)}>
    <View className="border-continuous bg-card flex-row items-center gap-2 rounded-xl px-3 py-2.5">
      <View className="bg-destructive h-2 w-2 rounded-full" />
      <Text
        className="text-footnote text-muted-foreground flex-1"
        numberOfLines={2}
      >
        {message}
      </Text>
    </View>
  </Animated.View>
);

/**
 * The notice that the Conversation is full of photos, with its way out. Its
 * New conversation button is named like the header's, so a test tells the two
 * apart by this.
 */
export const CONVERSATION_FULL_NOTICE = "conversation-full";

/**
 * The Conversation holds as many Attachments as it can (ADR 0018): eve
 * resends every earlier image on every model call, so a photo-heavy
 * Conversation would run into Arnold's turn budget and have a turn cancelled
 * with nothing to show for it. The way out is a Conversation of its own,
 * offered right here rather than only in the header, where a User met by this
 * message wouldn't think to look.
 */
const PromptInputConversationFull = () => {
  const { isGenerating, isLoading, onNewConversation } = useChatContext();
  const { t } = useTranslation();
  // A reset mid-turn would leave the turn running on Arnold, where it could
  // still change a Plan nobody sees: the header's button waits too.
  const isBusy = isGenerating || Boolean(isLoading);

  return (
    <Animated.View
      className="px-3 pb-2"
      entering={FadeIn.duration(200)}
      exiting={FadeOut.duration(150)}
    >
      <View
        className="border-continuous bg-card gap-2 rounded-xl px-3 py-2.5"
        testID={CONVERSATION_FULL_NOTICE}
      >
        <Text className="text-footnote text-muted-foreground">
          {t("arnold.attachments.conversationFull", {
            count: MAX_ATTACHMENTS_PER_CONVERSATION,
          })}
        </Text>
        {/* Spanning the card rather than hugging its label: at the largest
            text size a hugged pill grows past the card's edge, and so does
            a longer translation of the label at any size. */}
        <Button
          disabled={isBusy}
          label={t("arnold.newConversation")}
          onPress={onNewConversation}
          size="sm"
          variant="secondary"
        />
      </View>
    </Animated.View>
  );
};

/**
 * One picked Attachment: its thumbnail, read from the file on this device,
 * with an × on its corner. The × is a button of its own, so VoiceOver reads
 * the photo and then the way to drop it.
 */
const PickedAttachment = ({
  attachment,
  onRemove,
  position,
  total,
}: {
  attachment: ChatAttachment;
  onRemove?: (id: string) => void;
  position: number;
  total: number;
}) => {
  const { t } = useTranslation();

  const remove = useCallback(
    () => onRemove?.(attachment.id),
    [attachment.id, onRemove]
  );

  return (
    <View>
      <Image
        accessibilityLabel={t("arnold.attachments.pickedPhoto", {
          position,
          total,
        })}
        // `accessible`, or the label is set on a view VoiceOver never stops
        // at: expo-image's `isAccessibilityElement` is `accessible ?? false`,
        // which would leave the User only the × buttons.
        accessible
        className="border-continuous bg-secondary h-16 w-16 rounded-xl"
        contentFit="cover"
        source={{ uri: attachment.uri }}
      />
      <Pressable
        // Named with its photo's place, so the four buttons are told apart
        // in the VoiceOver rotor, where the thumbnails aren't read with them.
        accessibilityLabel={t("arnold.attachments.removePhoto", {
          position,
          total,
        })}
        accessibilityRole="button"
        // `secondary` with a hairline, not `background`: the badge has to
        // read both on a photo and on the Conversation behind the composer,
        // which is black.
        className="border-border bg-secondary absolute top-1 right-1 h-6 w-6 items-center justify-center rounded-full border active:opacity-70"
        hitSlop={10}
        onPress={remove}
      >
        <SymbolImage
          className="text-caption-1-emphasized text-foreground"
          name="xmark"
        />
      </Pressable>
    </View>
  );
};

/** The material the composer is made of: glass, or a blur where there's none. */
const ComposerSurface = ({
  children,
  className,
  isInteractive,
  testID,
}: {
  children: ReactNode;
  className: string;
  isInteractive?: boolean;
  testID?: string;
}) => (
  <ScopedVariables variables={{ "--composer-radius": 22 }}>
    {isLiquidGlassAvailable() ? (
      <StyledGlassView
        className={cn(
          "border-continuous rounded-(--composer-radius)",
          className
        )}
        glassEffectStyle="regular"
        isInteractive={isInteractive}
        testID={testID}
      >
        {children}
      </StyledGlassView>
    ) : (
      // The blur needs clipping to keep inside the rounded corners; the glass
      // view draws its own.
      <StyledBlurView
        className={cn(
          "border-continuous overflow-hidden rounded-(--composer-radius)",
          className
        )}
        testID={testID}
        tint="systemChromeMaterial"
      >
        {children}
      </StyledBlurView>
    )}
  </ScopedVariables>
);

/**
 * The tray the picked Attachments sit on. A sent Attachment's tile is named
 * the same way for VoiceOver, in its own place in the Conversation, so a
 * test tells the two apart by this.
 */
export const ATTACHMENT_TRAY = "composer-attachments";

/**
 * The Attachments picked for the next message, in a row above the text
 * field, oldest first (ADR 0018). The tray hugs them, so one photo doesn't
 * draw a bar across the Conversation, and nothing picked renders nothing, so
 * the composer keeps its own height.
 */
export const PromptInputAttachments = () => {
  const { attachments, onRemoveAttachment } = useChatContext();

  if (!attachments?.length) {
    return null;
  }

  return (
    <Animated.View
      className="mx-3 mb-2 self-start"
      entering={FadeIn.duration(200)}
      exiting={FadeOut.duration(150)}
    >
      {/* The composer's own material, so a message scrolling past behind
          the thumbnails is blurred rather than showing through the gaps. */}
      <ComposerSurface
        className="flex-row gap-2 p-1.5"
        testID={ATTACHMENT_TRAY}
      >
        {attachments.map((attachment, index) => (
          <PickedAttachment
            attachment={attachment}
            key={attachment.id}
            onRemove={onRemoveAttachment}
            position={index + 1}
            total={attachments.length}
          />
        ))}
      </ComposerSurface>
    </Animated.View>
  );
};

/**
 * Root container for the message composer. Positions itself at the bottom of
 * the `<Conversation />` using the shared conversation context. Children are
 * laid out in a horizontal row inside a glass container.
 */
export const PromptInput = ({ children }: { children: ReactNode }) => {
  const { promptInputStyle, onPromptInputLayout } = useConversationContext();
  const { errorMessage, isConversationFull } = useChatContext();

  return (
    <Animated.View
      onLayout={onPromptInputLayout}
      className="absolute right-0 left-0"
      style={promptInputStyle}
    >
      {errorMessage ? <PromptInputError message={errorMessage} /> : null}
      {isConversationFull ? <PromptInputConversationFull /> : null}
      <PromptInputAttachments />
      <AnimatedGlassContainer
        spacing={8}
        className="flex-1 flex-row items-end gap-2.5 p-3"
      >
        {children}
      </AnimatedGlassContainer>
    </Animated.View>
  );
};

/**
 * A circular glass button for actions (e.g. attachments, camera). Disabled it
 * dims and reports itself as such: liquid glass only stops taking them, which
 * on its own would leave the button looking live.
 */
export const PromptInputAction = ({
  disabled,
  ...props
}: {
  accessibilityLabel: string;
  children: ReactNode;
  disabled?: boolean;
  onPress?: () => void;
}) => (
  <TouchableGlass
    accessibilityRole="button"
    accessibilityState={{ disabled: Boolean(disabled) }}
    accessible
    disabled={disabled}
    hitSlop={4}
    {...props}
    className={cn(
      "h-11 w-11 items-center justify-center rounded-full",
      disabled && "opacity-50"
    )}
  />
);

/** The composer's own shape, holding the text field and Send. */
export const COMPOSER_FIELD = "composer-field";

/**
 * Glass-wrapped container for the textarea and submit button. A `leading`
 * action (the Arnold redesign's "+") sits inside it at its leading edge, as
 * Send sits at its trailing one, and both stay on the last line as a long
 * message grows the field.
 */
export const PromptInputBody = ({
  children,
  leading,
}: {
  children: ReactNode;
  leading?: ReactNode;
}) => (
  <ComposerSurface
    className={cn("flex-1 flex-row", leading !== undefined && "items-end")}
    isInteractive
    testID={COMPOSER_FIELD}
  >
    {leading}
    {children}
  </ComposerSurface>
);

/**
 * Auto-growing text input for composing messages. Reads/writes the current
 * input value from `ChatContext`.
 */
export const PromptInputTextarea = ({
  afterLeadingAction,
  placeholder,
  maxLength = 1000,
}: {
  /**
   * The field follows an action inside the composer (`PromptInputBody`'s
   * `leading`), whose 44 pt target already holds the gap before the text.
   */
  afterLeadingAction?: boolean;
  placeholder: string;
  maxLength?: number;
}) => {
  const { input, setInput } = useChatContext();
  const inputRef = useRef<TextInputInstance>(null);
  // SAFETY: The foreground theme token is a CSS color string in every theme.
  const foreground = useCSSVariable("--color-foreground") as string;

  useEffect(() => {
    if (input === "") {
      // biome-ignore lint/suspicious/noUnnecessaryConditions: the ref is null until the TextInput mounts
      inputRef.current?.clear();
    }
  }, [input]);

  return (
    <TextInput
      className={cn(
        "text-callout text-foreground dark:text-foreground max-h-25 flex-1 py-3 pr-2",
        afterLeadingAction ? "pl-0" : "pl-4"
      )}
      cursorColor={foreground}
      maxLength={maxLength}
      multiline
      nativeID="composer"
      onChangeText={setInput}
      placeholder={placeholder}
      ref={inputRef}
      selectionColor={foreground}
      value={input}
    />
  );
};

/**
 * Submit button that sends the current input and its Attachments. While the
 * model is generating it's Stop, which cancels the turn, when the chat offers
 * one (`onStop`), and a spinner when it doesn't. `prominent` (the Arnold
 * redesign) draws a Send that can send in the primary lime, as the app's
 * other main actions are; one that can't looks the same either way. Reads
 * state from `ChatContext`.
 */
export const PromptInputSubmit = ({
  prominent = false,
}: {
  prominent?: boolean;
}) => {
  const { attachments, input, isGenerating, isLoading, onSend, onStop } =
    useChatContext();

  const { t } = useTranslation();

  // SAFETY: The foreground theme token is a CSS color string in every theme.
  const foreground = useCSSVariable("--color-foreground") as string;

  if (isGenerating && onStop) {
    // Figma's `Stop`: the lime circle, live whatever the composer holds.
    return (
      <Button
        accessibilityLabel={t("arnold.composer.stop")}
        className="m-1.25"
        icon="stop.fill"
        onPress={onStop}
        shape="circle"
      />
    );
  }

  // A photo on its own is a message too (ADR 0018): "what is this machine?"
  // can be just a picture.
  const hasMessage = Boolean(input.trim()) || Boolean(attachments?.length);
  const disabled = !hasMessage || isGenerating || isLoading;

  return (
    <Pressable
      accessibilityLabel={t("arnold.composer.send")}
      accessibilityRole="button"
      className={cn(
        "border-continuous m-1.25 h-8.5 w-8.5 items-center justify-center rounded-full active:opacity-70",
        disabled && "bg-secondary",
        !disabled && (prominent ? "bg-primary" : "bg-foreground")
      )}
      disabled={disabled}
      onPress={onSend}
    >
      {isGenerating ? (
        <Animated.View entering={FadeIn} exiting={FadeOut}>
          <ActivityIndicator color={foreground} size="small" />
        </Animated.View>
      ) : (
        <SymbolImage
          className={cn(
            "text-body-emphasized",
            disabled && "text-muted-foreground",
            !disabled &&
              (prominent
                ? "text-primary-foreground dark:text-primary-foreground"
                : "text-background dark:text-background")
          )}
          name="arrow.up"
          sfEffect="scale/up"
        />
      )}
    </Pressable>
  );
};
