/**
 * Stand-in for `~/components/ui/button`, whose SwiftUI views can't mount
 * under Jest: a Pressable with the button role, its label as text and the
 * native disabled state, and its `variant` (`default` unless given) kept on
 * the button for a test to read. Use it with
 * `jest.mock("~/components/ui/button", () => jest.requireActual("~/test-utils/button-stub"))`.
 */
import type { ComponentType } from "react";
import { Pressable, Text } from "react-native";
import type { PressableProps } from "react-native";

// SAFETY: Pressable spreads every prop it doesn't know onto its host View, so `variant` reaches the rendered tree untouched.
const ReadablePressable = Pressable as ComponentType<
  PressableProps & { variant?: string }
>;

interface ButtonProps {
  accessibilityHint?: string;
  accessibilityLabel?: string;
  disabled?: boolean;
  isLoading?: boolean;
  label?: string;
  loadingLabel?: string;
  onPress?: () => void;
  testID?: string;
  variant?: "default" | "secondary" | "destructive" | "ghost";
}

export const Button = ({
  accessibilityHint,
  accessibilityLabel,
  disabled,
  isLoading,
  label,
  loadingLabel,
  onPress,
  testID,
  variant = "default",
}: ButtonProps) => {
  const shown = isLoading && loadingLabel ? loadingLabel : label;

  return (
    <ReadablePressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{
        busy: !!isLoading,
        disabled: !!(disabled || isLoading),
      }}
      disabled={!!(disabled || isLoading)}
      onPress={onPress}
      testID={testID}
      variant={variant}
    >
      {shown ? <Text>{shown}</Text> : null}
    </ReadablePressable>
  );
};
