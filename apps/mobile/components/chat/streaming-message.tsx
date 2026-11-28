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
 * The answer still arriving. With a status (a tool running, the Arnold
 * redesign), the status line says what Arnold is doing under whatever he has
 * written so far, and stands alone, with no empty bubble, before he has
 * written anything. The status is read from the chat itself, so it changes
 * without the list's rows being drawn again.
 */
export const StreamingAnswer = ({ store }: { store: StreamingStore }) => {
  const { status } = useChatContext();
  const text = useSyncExternalStore(store.subscribe, store.get);

  if (!status) {
    return (
      <Message from="assistant">
        <StreamingMessage store={store} />
      </Message>
    );
  }

  return (
    <>
      {text ? (
        <Message from="assistant">
          <StreamingMessage store={store} />
        </Message>
      ) : null}
      <ArnoldStatusLine status={status} />
    </>
  );
};
