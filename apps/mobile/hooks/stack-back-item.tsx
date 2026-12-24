import { router } from "expo-router";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Platform, Pressable } from "react-native";

import { Text } from "~/components/ui/text";
import { useHeaderItemColors } from "~/hooks/header-item-colors";

const goBack = () => router.back();

/** Back on Android, whose native stack draws no header items. */
const AndroidBackButton = () => {
  const { t } = useTranslation();

  return (
    <Pressable accessibilityRole="button" hitSlop={8} onPress={goBack}>
      <Text variant="large">{t("common.back")}</Text>
    </Pressable>
  );
};

const renderAndroidBackButton = () => <AndroidBackButton />;

/**
 * The header options drawing a back item for a screen that is the first of its
 * own stack, over something under that stack (an auth screen over the new
 * Welcome, onboarding's first question over the Workout tab): its native back
 * button only knows its own stack, so it shows none.
 */
export const useStackBackItem = () => {
  const { t } = useTranslation();
  const itemColors = useHeaderItemColors();

  return useMemo(
    () => ({
      headerBackVisible: false,
      headerLeft:
        Platform.OS === "android" ? renderAndroidBackButton : undefined,
      unstable_headerLeftItems: () => [
        {
          ...itemColors.plain,
          accessibilityLabel: t("common.back"),
          icon: { name: "chevron.left" as const, type: "sfSymbol" as const },
          label: t("common.back"),
          onPress: goBack,
          type: "button" as const,
        },
      ],
    }),
    [itemColors, t]
  );
};
