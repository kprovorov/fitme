import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { SymbolImage } from "~/components/symbol-image";
import { DropdownMenu } from "~/components/ui/dropdown-menu";
import type { DropdownMenuItem } from "~/components/ui/dropdown-menu";
import { Separator } from "~/components/ui/separator";
import { Text } from "~/components/ui/text";
import { useStackedLayout } from "~/hooks/stacked-layout";
import { cn } from "~/lib/utils";

interface AnswerRowProps {
  label: string;
  /** Numbers are in mono, as Figma draws them. */
  numeric: boolean;
  /** The `Separator` above the row: off on a list's first row. */
  separator: boolean;
  /** What VoiceOver reads (units spelled out), `undefined` while Not Set. */
  spokenValue: string | undefined;
  /** The row's name in a test; its value adds `-value`. */
  testID: string;
  /** What the row shows, `undefined` while Not Set. */
  value: string | undefined;
}

/**
 * How a row is drawn: its label, its value (Not Set while empty) and the
 * chevron saying what it opens. At the accessibility text sizes the value
 * goes under the label, at the start, with the chevron after it.
 */
const AnswerRowContent = ({
  chevron,
  label,
  numeric,
  separator,
  testID,
  value,
}: Omit<AnswerRowProps, "spokenValue"> & {
  chevron: "chevron.right" | "chevron.up.chevron.down";
}) => {
  const { t } = useTranslation();
  const stacked = useStackedLayout();

  const valueText = (
    <Text
      className={cn(
        stacked ? "shrink" : "max-w-1/2 text-right",
        value === undefined && "text-body text-muted-foreground",
        value !== undefined &&
          (numeric
            ? "text-mono-body-semibold text-foreground"
            : "text-body-emphasized text-foreground")
      )}
      testID={`${testID}-value`}
    >
      {value ?? t("profileForm.notSet")}
    </Text>
  );

  // As wide for either chevron, so every row's value ends at the same edge.
  const symbol = (
    <View className="w-3.5 shrink-0 items-center">
      <SymbolImage
        className="text-footnote text-muted-foreground"
        name={chevron}
      />
    </View>
  );

  return (
    <>
      {separator ? <Separator /> : null}
      {stacked ? (
        <View className="gap-xs pr-sm min-h-11 py-2.5">
          <Text className="text-body text-muted-foreground">{label}</Text>
          <View className="gap-xs flex-row items-center">
            {valueText}
            {symbol}
          </View>
        </View>
      ) : (
        <View className="gap-xs pr-sm min-h-11 flex-row items-center py-2.5">
          <Text className="text-body text-muted-foreground flex-1">
            {label}
          </Text>
          {valueText}
          {symbol}
        </View>
      )}
    </>
  );
};

/**
 * One answer of the Profile picked from a short list (Figma's Onboarding /
 * Summary Row, up-down chevron): it opens the native menu over itself, with a
 * checkmark on the current answer.
 */
export const AnswerMenuRow = ({
  items,
  spokenValue,
  ...row
}: AnswerRowProps & {
  /** The menu's choices, the current one checked. */
  items: DropdownMenuItem[];
}) => {
  const { t } = useTranslation();

  return (
    <View>
      {/* The row is drawn here and the menu laid over it, so its layout
          (large text included) is React Native's alone. The menu reads the
          label and value as one; the drawn text would otherwise be read
          again on its own. */}
      <View
        accessibilityElementsHidden
        className="pl-sm"
        importantForAccessibility="no-hide-descendants"
      >
        <AnswerRowContent chevron="chevron.up.chevron.down" {...row} />
      </View>
      <DropdownMenu
        accessibilityHint={t("profileForm.training.menuHint")}
        accessibilityLabel={row.label}
        accessibilityValue={spokenValue ?? t("profileForm.notSet")}
        className="absolute inset-0"
        fill
        items={items}
        testID={`${row.testID}-menu`}
      />
    </View>
  );
};

/**
 * One answer of the Profile picked on its own screen (Figma's Onboarding /
 * Summary Row, right chevron), one button read as its label and value.
 */
export const AnswerLinkRow = ({
  hint,
  onPress,
  spokenValue,
  ...row
}: AnswerRowProps & {
  /** What VoiceOver says it opens. */
  hint: string;
  onPress: () => void;
}) => {
  const { t } = useTranslation();

  return (
    <Pressable
      accessibilityHint={hint}
      accessibilityLabel={row.label}
      accessibilityRole="button"
      accessibilityValue={{ text: spokenValue ?? t("profileForm.notSet") }}
      className="active:bg-accent pl-sm"
      onPress={onPress}
      testID={row.testID}
    >
      <AnswerRowContent chevron="chevron.right" {...row} />
    </Pressable>
  );
};
