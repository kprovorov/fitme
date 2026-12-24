import { Stack, useCanGoBack, useRoute } from "expo-router";
import {
  useHeaderHeight,
  useNavigationState,
} from "expo-router/react-navigation";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { EdgeFades, TITLE_MAX_FONT_SCALE } from "~/components/start/edge-fades";
import { QuestionProgress } from "~/components/start/question-progress";
import { Button } from "~/components/ui/button";
import { Text } from "~/components/ui/text";
import { H1 } from "~/components/ui/typography";
import { useStackBackItem } from "~/hooks/stack-back-item";
import type { OnboardingQuestion } from "~/lib/onboarding-draft";
import { QUESTION_COUNT, questionPosition } from "~/lib/onboarding-flow";

/**
 * Figma's progress starts 76 pt from the left edge, after the back button,
 * and ends at the `sm` gutter.
 */
const PROGRESS_LEADING = 76;
const EDGE_GAP = 16;

interface QuestionScreenProps {
  /**
   * Under the caption, above the space the controls are centred in (height's
   * and weight's unit tabs). A screen whose controls must line up with one
   * that has it (age's wheel with height's) reserves its room.
   */
  accessory?: ReactNode;
  /** What it asks, in the middle of the space under the caption. */
  children: ReactNode;
  /** Whether Continue is on: something is picked, or a value is set. */
  canContinue: boolean;
  caption: string;
  /**
   * One answer changed from the summary rather than asked on the way: no
   * progress, and no room for Skip under Continue.
   */
  isChange?: boolean;
  onContinue: () => void;
  question: OnboardingQuestion;
  title: string;
}

/**
 * One onboarding question (the iOS Figma file, Onboarding v2): the back
 * button and the progress ("1/9") in the header, the title and its caption,
 * the controls in the middle of the space left, and Continue pinned at the
 * bottom with room for Skip under it. When it doesn't fit (a small iPhone,
 * the largest text sizes, a long language) it scrolls from the top, fading
 * under the header and above Continue, which stays where it is. While Continue
 * is off VoiceOver says why. Opened over the Workout tab (a signed-in User
 * with no Profile) it's the first screen of its stack, with a back item of
 * its own. The summary opens it again to change one answer
 * (`isChange`), without the progress and Skip.
 */
export const QuestionScreen = ({
  accessory,
  canContinue,
  caption,
  children,
  isChange = false,
  onContinue,
  question,
  title,
}: QuestionScreenProps) => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const { width } = useWindowDimensions();
  const { key } = useRoute();
  const isFirst = useNavigationState((state) => state.routes[0]?.key === key);
  const canGoBack = useCanGoBack();
  const backItem = useStackBackItem();
  // SAFETY: The imported design tokens define --color-foreground as a hex color string.
  const foreground = useCSSVariable("--color-foreground") as string;

  return (
    <View className="flex-1">
      <Stack.Screen
        options={{
          ...(isFirst && canGoBack && backItem),
          headerBackButtonDisplayMode: "minimal",
          headerShown: true,
          headerTintColor: foreground,
          headerTitle: "",
          headerTransparent: true,
          unstable_headerRightItems: () =>
            isChange
              ? []
              : [
                  {
                    element: (
                      <QuestionProgress
                        current={questionPosition(question)}
                        total={QUESTION_COUNT}
                        width={width - PROGRESS_LEADING - EDGE_GAP}
                      />
                    ),
                    hidesSharedBackground: true,
                    type: "custom",
                  },
                ],
        }}
      />
      <View className="flex-1">
        <ScrollView
          contentContainerClassName="grow px-sm"
          contentContainerStyle={{ paddingTop: headerHeight + EDGE_GAP }}
          contentInsetAdjustmentBehavior="never"
        >
          <View className="gap-xs">
            <H1
              className="text-foreground"
              maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE}
            >
              {title}
            </H1>
            <Text className="text-muted-foreground">{caption}</Text>
          </View>
          {accessory === undefined ? null : (
            <View className="pt-md">{accessory}</View>
          )}
          <View className="grow justify-center py-7.5">{children}</View>
        </ScrollView>
        <EdgeFades topHeight={headerHeight + EDGE_GAP} />
      </View>
      <View
        className="gap-xs px-sm"
        style={{ paddingBottom: insets.bottom + EDGE_GAP }}
      >
        <Button
          accessibilityHint={
            canContinue ? undefined : t("onboarding.questions.pickToContinue")
          }
          disabled={!canContinue}
          label={t("common.continue")}
          onPress={onContinue}
          size="lg"
          testID="continue-button"
        />
        {/* Skip's place, under Continue; Skip itself comes with its own ticket. */}
        {isChange ? null : <View className="h-(--size-button-pill-lg)" />}
      </View>
    </View>
  );
};
