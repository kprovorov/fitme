import { View } from "react-native";
import type { SFSymbol } from "sf-symbols-typescript";

import { SymbolImage } from "~/components/symbol-image";
import { Button } from "~/components/ui/button";
import { Large, Muted } from "~/components/ui/typography";

/** An empty state's symbol, standing alone over its title. */
const SYMBOL_SIZE = 48;

interface ExerciseUnavailableProps {
  /** Its one action (Try Again, Back to Library); none for a state with nowhere to go. */
  action?: { label: string; onPress: () => void };
  /** Whether the action spans the width (Add Routine) rather than fitting its label. */
  fillAction?: boolean;
  message: string;
  symbol: SFSymbol;
  title: string;
}

/**
 * What the Exercise detail screen or its guide shows with no Exercise to
 * show (not found, failed to load, no steps): a muted SF Symbol, a title and
 * a muted line, centred, with its one action under them (Figma's
 * `ContentUnavailableView`, FIT-737). The Plan screen's states and a Workout
 * Session's load error (`SessionUnavailable`) use it too.
 */
export const ExerciseUnavailable = ({
  action,
  fillAction = false,
  message,
  symbol,
  title,
}: ExerciseUnavailableProps) => {
  const handleAction = action?.onPress;

  return (
    <View
      className="gap-md px-sm flex-1 items-center justify-center"
      testID="exercise-unavailable"
    >
      <View className="gap-sm items-center">
        <SymbolImage
          className="text-muted-foreground"
          name={symbol}
          size={SYMBOL_SIZE}
        />
        <View className="gap-xs items-center">
          <Large className="text-center">{title}</Large>
          <Muted className="text-center">{message}</Muted>
        </View>
      </View>
      {action ? (
        <Button
          className={fillAction ? "self-stretch" : undefined}
          fill={fillAction}
          label={action.label}
          onPress={handleAction}
          size="lg"
        />
      ) : null}
    </View>
  );
};
