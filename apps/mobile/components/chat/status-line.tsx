import { Text } from "react-native";

/**
 * That Arnold is working (Figma's `ArnoldStatusLine`): one muted line under
 * everything he has shown so far, the catalog's words for the tool he runs,
 * or "Working…", never a tool's name. It isn't announced as it changes: the
 * screen tells VoiceOver and TalkBack once per message that he started.
 */
export const ArnoldStatusLine = ({ status }: { status: string }) => (
  <Text className="text-subhead text-muted-foreground mb-2">{status}</Text>
);
