/**
 * `~/components/ui/picker` under Jest (its SwiftUI `Picker` can't mount),
 * mocked per test file:
 *
 *   jest.mock("~/components/ui/picker", () =>
 *     jest.requireActual("~/test-utils/picker-stub")
 *   );
 *
 * A wheel is an adjustable View carrying its spoken label and value, its
 * options' labels (`accessibilityHint`, joined by "|"), the first and last
 * option as `min` and `max` and the selection as `now`; its `valueChange`
 * event (`fireEvent(wheel, "valueChange", value)`) turns it. A segmented
 * control (`Tabs`) is a tab list, each option a `tab` named by its spoken
 * label (or its label), selected when it's the value, pressing one picking it.
 * The menu style isn't stubbed: a test reaching it fails.
 */
import { Pressable, Text, View } from "react-native";

import type { PickerProps, PickerValue } from "~/components/ui/picker";

export const Picker = <TValue extends PickerValue>({
  accessibilityLabel,
  accessibilityValue,
  onValueChange,
  options,
  testID,
  value,
  variant = "menu",
}: PickerProps<TValue>) => {
  if (variant === "segmented") {
    return (
      <View accessibilityRole="tablist" testID={testID}>
        {options.map((option) => (
          <Pressable
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            accessibilityRole="tab"
            accessibilityState={{ selected: option.value === value }}
            key={option.value}
            onPress={() => onValueChange?.(option.value)}
          >
            <Text>{option.label}</Text>
          </Pressable>
        ))}
      </View>
    );
  }

  if (variant !== "wheel") {
    throw new Error(`The picker stub has no "${variant}" style`);
  }

  const now = options.findIndex((option) => option.value === value);

  return (
    <View
      accessibilityHint={options.map((option) => option.label).join("|")}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="adjustable"
      accessibilityValue={{
        max: Number(options.at(-1)?.value),
        min: Number(options[0]?.value),
        now: now === -1 ? undefined : Number(value),
        text: accessibilityValue ?? options[now]?.label,
      }}
      // @ts-expect-error -- fired by fireEvent(…, "valueChange", value)
      onValueChange={onValueChange}
      testID={testID}
    />
  );
};
