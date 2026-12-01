import { useRouter } from "expo-router";
import { useCallback } from "react";
import type { ReactNode } from "react";
import { View } from "react-native";

import { CreatePlanChoices } from "~/components/plans/create-plan-choices";
import { SymbolImage } from "~/components/symbol-image";
import { Large, Muted } from "~/components/ui/typography";
import { CREATE_PLAN_NAMING_STEP } from "~/lib/plan-draft";

/** The empty state's symbol, standing alone over its title. */
const EMPTY_SYMBOL_SIZE = 48;

interface CreatePlanEmptyStateProps {
  /** What goes between the message and the tiles (the Workout tab's Manage Plans). */
  children?: ReactNode;
  message: string;
  testID?: string;
  title: string;
}

/**
 * A screen with no Plan to show (Figma's No Plans Yet, on My Plans and the
 * Workout tab): the dumbbell, what's missing, and the two Create Plan
 * choices right there. Build it yourself opens Create Plan at its naming
 * step; Ask Arnold opens the planner, or the paywall for a free User.
 */
export const CreatePlanEmptyState = ({
  children,
  message,
  testID,
  title,
}: CreatePlanEmptyStateProps) => {
  const router = useRouter();

  const buildByHand = useCallback(() => {
    router.push({
      params: { step: CREATE_PLAN_NAMING_STEP },
      pathname: "/plans/create",
    });
  }, [router]);

  const openPlanner = useCallback(() => {
    router.push("/planner");
  }, [router]);

  return (
    <View className="gap-md flex-1 justify-center" testID={testID}>
      <View className="gap-sm items-center">
        {/* Figma's No Plans Yet draws it in the foreground color. */}
        <SymbolImage
          className="text-foreground"
          name="dumbbell"
          size={EMPTY_SYMBOL_SIZE}
        />
        <View className="gap-xs items-center">
          {/* A heading, so VoiceOver's rotor finds it. */}
          <Large accessibilityRole="header" className="text-center">
            {title}
          </Large>
          <Muted className="text-center">{message}</Muted>
        </View>
      </View>
      {children}
      <View className="gap-4">
        <CreatePlanChoices
          onBuildByHand={buildByHand}
          onOpenPlanner={openPlanner}
        />
      </View>
    </View>
  );
};
