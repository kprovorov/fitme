import { useSyncExternalStore } from "react";
import { Text } from "react-native";

import { isArnoldRedesignEnabled } from "~/lib/feature-flags";

import { useChatContext } from "./chat-context";
import { Message } from "./message";
import { ArnoldStatusLine } from "./status-line";
import type { StreamingStore } from "./streaming-store";

export const StreamingMessage = ({ store }: { store: StreamingStore }) => {
  const text = useSyncExternalStore(store.subscribe, store.get);

  return (
    <Text className="text-body text-foreground">
      {text || "..."}
      <Text className="opacity-40">▌</Text>
    </Text>
  );
};

/**
 * The answer still arriving. With the Arnold redesign there's no bubble
 * until Arnold has written something (Figma's `Answering / Stop` frame):
 * Stop says the turn runs, and the status line, while a tool does.
 */
export const StreamingAnswer = ({ store }: { store: StreamingStore }) => {
  const text = useSyncExternalStore(store.subscribe, store.get);

  if (!text && isArnoldRedesignEnabled()) {
    return null;
  }

  return (
    <Message from="assistant">
      <StreamingMessage store={store} />
    </Message>
  );
};

/**
 * That Arnold is working, under everything in the Conversation, his cards
 * included: from the moment a message is sent, before his first event, until
 * his answer's text streams. Read from the chat itself, so it changes without
 * the list's rows being drawn again.
 */
export const StreamingStatus = () => {
  const { status } = useChatContext();

  return status ? <ArnoldStatusLine status={status} /> : null;
};
