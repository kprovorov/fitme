import { useEffect } from "react";
import { AccessibilityInfo, Platform, Text } from "react-native";

/**
 * What Arnold is doing while a tool runs (Figma's `ArnoldStatusLine`): one
 * muted line under his answer, the catalog's words for the tool, never its
 * name. VoiceOver reads each new status once, queued after whatever it is
 * saying, so the User's focus stays where it is; TalkBack hears it through
 * the live region.
 */
export const ArnoldStatusLine = ({ status }: { status: string }) => {
  useEffect(() => {
    if (Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibilityWithOptions(status, {
        queue: true,
      });
    }
  }, [status]);

  return (
    <Text
      accessibilityLiveRegion="polite"
      className="text-subhead text-muted-foreground mb-2"
    >
      {status}
    </Text>
  );
};
