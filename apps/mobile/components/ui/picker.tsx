import {
  Picker as SwiftUIPicker,
  Text as SwiftUIText,
} from "@expo/ui/swift-ui";
import {
  accessibilityLabel as spokenLabel,
  accessibilityValue as spokenValue,
  foregroundStyle,
  pickerStyle,
  tag,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import type { PickerStyleType } from "@expo/ui/swift-ui/modifiers";
import { useCallback } from "react";

import { SwiftUIHost, useSwiftUITheme } from "~/components/ui/swift-ui";
import { cn } from "~/lib/utils";

type PickerValue = string | number;

interface PickerOption<TValue extends PickerValue> {
  /** What VoiceOver reads for the option, when its label isn't enough ("ft, in"). */
  accessibilityLabel?: string;
  label: string;
  value: TValue;
}

interface PickerProps<TValue extends PickerValue> {
  /** What VoiceOver calls the control. */
  accessibilityLabel?: string;
  /**
   * What VoiceOver reads as the control's value ("178 centimeters"), in
   * place of the selected option's label.
   */
  accessibilityValue?: string;
  className?: string;
  /** Shown next to (or above) the control, depending on the style. */
  label?: string;
  onValueChange?: (value: TValue) => void;
  options: PickerOption<TValue>[];
  testID?: string;
  value?: TValue;
  variant?: PickerStyleType;
}

/**
 * A SwiftUI `Picker`. Every selectable option is a SwiftUI `Text` carrying a
 * `tag` modifier — that tag is what SwiftUI reports back on selection, so the
 * option values round-trip as-is.
 */
const Picker = <TValue extends PickerValue>({
  accessibilityLabel,
  accessibilityValue,
  options,
  value,
  onValueChange,
  label,
  variant = "menu",
  className,
  testID,
}: PickerProps<TValue>) => {
  const theme = useSwiftUITheme();

  const isWheel = variant === "wheel";

  const handleSelectionChange = useCallback(
    // SAFETY: SwiftUI reports a selected option's tag, and every option tag is a TValue.
    (selection: TValue | null) => onValueChange?.(selection as TValue),
    [onValueChange]
  );

  return (
    <SwiftUIHost
      className={cn(isWheel ? "h-52 flex-1" : "w-full", className)}
      matchContents={isWheel ? undefined : { vertical: true }}
    >
      <SwiftUIPicker
        label={label}
        modifiers={[
          pickerStyle(variant),
          tint(theme.primary),
          ...(accessibilityLabel ? [spokenLabel(accessibilityLabel)] : []),
          ...(accessibilityValue ? [spokenValue(accessibilityValue)] : []),
        ]}
        onSelectionChange={handleSelectionChange}
        selection={value ?? null}
        testID={testID}
      >
        {options.map((option) => (
          <SwiftUIText
            key={option.value}
            modifiers={[
              tag(option.value),
              // The wheel ignores `tint`, so its selected row is set in
              // `primary` by hand; the others keep the system color.
              ...(isWheel && option.value === value
                ? [foregroundStyle(theme.primary)]
                : []),
              ...(option.accessibilityLabel
                ? [spokenLabel(option.accessibilityLabel)]
                : []),
            ]}
          >
            {option.label}
          </SwiftUIText>
        ))}
      </SwiftUIPicker>
    </SwiftUIHost>
  );
};

Picker.displayName = "Picker";

export type { PickerOption, PickerProps, PickerValue };

export { Picker };
