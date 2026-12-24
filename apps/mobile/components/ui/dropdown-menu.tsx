import {
  Divider,
  Menu,
  Rectangle,
  RNHostView,
  Button as SwiftUIButton,
  Image as SwiftUIImage,
  Label as SwiftUILabel,
  Text as SwiftUIText,
  Toggle as SwiftUIToggle,
} from "@expo/ui/swift-ui";
import * as menuModifiers from "@expo/ui/swift-ui/modifiers";
import type * as React from "react";
import type { SFSymbol } from "sf-symbols-typescript";

import {
  FILL,
  SwiftUIHost,
  useClassColor,
  useSwiftUITheme,
} from "~/components/ui/swift-ui";

interface DropdownMenuItem {
  /**
   * Makes the item a choice, `true` for the current one: drawn as a toggle,
   * which the system marks with its checkmark in a column of its own (kept at
   * the accessibility text sizes, where a menu drops its items' images) and
   * VoiceOver reads as selected. Choosing the current one again does
   * nothing. Leave it out for an action.
   */
  checked?: boolean;
  destructive?: boolean;
  /** Shown dimmed, and can't be chosen. */
  disabled?: boolean;
  /** Tells items apart when two may share a label; the label without one. */
  id?: string;
  label: string;
  onPress?: () => void;
  /**
   * A second, smaller line under the label, as the system draws one (a
   * disabled item saying why it is).
   */
  subtitle?: string;
  /** Draws a separator above this item. */
  startsSection?: boolean;
  systemImage?: SFSymbol;
}

interface DropdownMenuProps {
  /** What VoiceOver says the menu button does, after its label. */
  accessibilityHint?: string;
  /** VoiceOver label for the menu button; required for an icon-only menu. */
  accessibilityLabel?: string;
  /** What VoiceOver reads as the button's value, after its label (the current choice). */
  accessibilityValue?: string;
  /**
   * React Native content used as the menu button. Takes precedence over
   * `label`/`systemImage`.
   */
  children?: React.ReactNode;
  className?: string;
  /**
   * Makes the menu's button an invisible area filling the menu, which
   * `className` sizes (`absolute inset-0` over a row): for a row drawn in
   * React Native underneath, whose own layout (Dynamic Type included) then
   * never depends on SwiftUI measuring it. Name it with
   * `accessibilityLabel` and hide the row from VoiceOver.
   */
  fill?: boolean;
  /**
   * Keeps the items in the order given even when the menu opens upward,
   * where the system otherwise lists them in reverse (so the first sits
   * nearest the button).
   */
  fixedOrder?: boolean;
  /**
   * The icon-only button's color class (`text-primary`); `foreground` without
   * one. Only the button: the items stay the system's.
   */
  iconColorClassName?: string;
  items: DropdownMenuItem[];
  /** Text label for the button that opens the menu. */
  label?: string;
  /** Fires on a plain tap; long press then opens the menu. */
  onPrimaryAction?: () => void;
  systemImage?: SFSymbol;
  testID?: string;
}

/** Apple HIG minimum tappable size, in points. */
const MIN_HIT_TARGET_SIZE = 44;

const DropdownMenu = ({
  accessibilityHint,
  accessibilityLabel,
  accessibilityValue,
  fill,
  fixedOrder,
  iconColorClassName,
  items,
  label,
  systemImage,
  children,
  onPrimaryAction,
  className,
  testID,
}: DropdownMenuProps) => {
  const theme = useSwiftUITheme();
  const iconColor = useClassColor(iconColorClassName);

  // SwiftUI's `Menu` only honours `systemImage` alongside a text label, so an
  // icon-only menu has to supply its button as a label view instead. A text
  // button is a label view too, in `primary`: a `tint` on the Menu would also
  // tint every item's icon (a destructive item's included), which the system
  // draws in the label color.
  const menuLabel = () => {
    if (fill) {
      // Not quite transparent, so SwiftUI still hit-tests it.
      return (
        <Rectangle
          modifiers={[
            menuModifiers.opacity(0.001),
            menuModifiers.frame({ maxHeight: FILL, maxWidth: FILL }),
            menuModifiers.contentShape(menuModifiers.shapes.rectangle()),
          ]}
        />
      );
    }

    if (children) {
      // SAFETY: RNHostView forwards children to React providers without reading element properties.
      return (
        <RNHostView matchContents>{children as React.ReactElement}</RNHostView>
      );
    }

    if (label) {
      return (
        <SwiftUILabel
          modifiers={[menuModifiers.foregroundStyle(theme.primary)]}
          systemImage={systemImage}
          title={label}
        />
      );
    }

    return (
      <SwiftUIImage
        color={iconColor ?? theme.foreground}
        modifiers={[
          menuModifiers.frame({
            height: MIN_HIT_TARGET_SIZE,
            width: MIN_HIT_TARGET_SIZE,
          }),
          menuModifiers.contentShape(menuModifiers.shapes.rectangle()),
        ]}
        systemName={systemImage}
      />
    );
  };

  return (
    <SwiftUIHost className={className} matchContents={!fill}>
      <Menu
        label={menuLabel()}
        modifiers={[
          ...(accessibilityLabel
            ? [menuModifiers.accessibilityLabel(accessibilityLabel)]
            : []),
          ...(accessibilityValue
            ? [menuModifiers.accessibilityValue(accessibilityValue)]
            : []),
          ...(accessibilityHint
            ? [menuModifiers.accessibilityHint(accessibilityHint)]
            : []),
          ...(fixedOrder ? [menuModifiers.menuOrder("fixed")] : []),
        ]}
        onPrimaryAction={onPrimaryAction}
        testID={testID}
      >
        {items.flatMap((item) => {
          const { onPress: handlePress } = item;
          const key = item.id ?? item.label;

          const itemModifiers = item.disabled
            ? [menuModifiers.disabled(true)]
            : undefined;

          // A menu reads a button's label views in order: its first text as
          // the title, its second as the line under it, and an image as its
          // icon.
          const labelViews = item.subtitle
            ? [
                <SwiftUIText key="title">{item.label}</SwiftUIText>,
                <SwiftUIText key="subtitle">{item.subtitle}</SwiftUIText>,
                ...(item.systemImage
                  ? [<SwiftUIImage key="icon" systemName={item.systemImage} />]
                  : []),
              ]
            : undefined;

          const entry =
            item.checked === undefined ? (
              <SwiftUIButton
                key={key}
                label={labelViews ? undefined : item.label}
                modifiers={itemModifiers}
                onPress={handlePress}
                role={item.destructive ? "destructive" : "default"}
                systemImage={labelViews ? undefined : item.systemImage}
              >
                {labelViews}
              </SwiftUIButton>
            ) : (
              <SwiftUIToggle
                isOn={item.checked}
                key={key}
                label={labelViews ? undefined : item.label}
                modifiers={itemModifiers}
                onIsOnChange={(isOn) => {
                  if (isOn) {
                    handlePress?.();
                  }
                }}
                systemImage={labelViews ? undefined : item.systemImage}
              >
                {labelViews}
              </SwiftUIToggle>
            );

          return [
            ...(item.startsSection ? [<Divider key={`${key}-divider`} />] : []),
            entry,
          ];
        })}
      </Menu>
    </SwiftUIHost>
  );
};

DropdownMenu.displayName = "DropdownMenu";

export type { DropdownMenuItem, DropdownMenuProps };

export { DropdownMenu };
