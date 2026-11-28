import type { ThreadMessage } from "@assistant-ui/react-native";
import { createContext, use } from "react";

import type { ShownAttachment, ShownUserMessage } from "~/lib/arnold-chat";

import type { StreamingStore } from "./streaming-store";

/** An Attachment picked for the next message, as the composer shows it. */
export interface ChatAttachment {
  id: string;
  /** A file on this device: the re-encoded JPEG (ADR 0018). */
  uri: string;
}

export interface ChatContextValue {
  /** The Attachments picked for the next message; none by default. */
  attachments?: readonly ChatAttachment[];
  /** The error state's text, in the App language; none while there's no error. */
  errorMessage?: string | null;
  input: string;
  isGenerating: boolean;
  /**
   * The Conversation holds as many Attachments as it can (ADR 0018): the
   * composer says so and offers a new Conversation, the only way on.
   */
  isConversationFull?: boolean;
  /** A saved Conversation is replaying; sends wait for it. */
  isLoading?: boolean;
  messages: readonly ThreadMessage[];
  /** Starts a Conversation of its own, as the header's "+" does. */
  onNewConversation?: () => void;
  /**
   * Opens the full-screen viewer on one message's Attachments, at the one
   * tapped (ADR 0018). The whole list goes, so the viewer can be swiped
   * through the message's photos; without it a sent photo doesn't open.
   */
  onOpenAttachment?: (
    attachments: readonly ShownAttachment[],
    index: number
  ) => void;
  /** Removes one picked Attachment, by its id (a thumbnail's ×). */
  onRemoveAttachment?: (id: string) => void;
  onSend: () => void;
  /**
   * Cancels the turn that's running. Given, Send is Stop while a turn runs
   * (the Arnold redesign); without it Send shows a spinner instead.
   */
  onStop?: () => void;
  setInput: (value: string) => void;
  /**
   * What Arnold is doing while a tool runs, in the App language ("Reading
   * your plan…"), shown under his answer; none otherwise. Never a tool's name.
   */
  status?: string | null;
  streamingStore: StreamingStore;
  /**
   * What a message of the User's shows: its own text, and the Attachments it
   * carried with the device copy each is drawn from. Neither is simply read
   * off the message (see `shownUserMessage`); without it a bubble shows its
   * text parts and no Attachment.
   */
  userMessage?: (message: ThreadMessage) => ShownUserMessage;
}

const ChatContext = createContext<ChatContextValue | null>(null);

export const ChatProvider = ChatContext.Provider;

export const useChatContext = () => {
  const ctx = use(ChatContext);

  if (!ctx) {
    throw new Error("useChatContext must be used within <Chat>");
  }

  return ctx;
};
