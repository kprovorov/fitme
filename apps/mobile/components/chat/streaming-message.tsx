import { useSyncExternalStore } from "react";
import { Text } from "react-native";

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
 * The answer still arriving. While a tool runs (the status line shows, the
 * Arnold redesign) and Arnold hasn't written anything yet, there's no empty
 * bubble: the status line stands alone. The status is read from the chat
 * itself, so it changes without the list's rows being drawn again.
 */
export const StreamingAnswer = ({ store }: { store: StreamingStore }) => {
  const { status } = useChatContext();
  const text = useSyncExternalStore(store.subscribe, store.get);

  if (status && !text) {
    return null;
  }

  return (
    <Message from="assistant">
      <StreamingMessage store={store} />
    </Message>
  );
};

/**
 * What Arnold is doing while a tool runs, under everything he has shown so
 * far in this answer, his cards included; nothing otherwise.
 */
export const StreamingStatus = () => {
  const { status } = useChatContext();

  return status ? <ArnoldStatusLine status={status} /> : null;
};
