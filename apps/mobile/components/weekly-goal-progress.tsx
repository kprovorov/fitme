import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Badge } from "~/components/ui/badge";
import { Text } from "~/components/ui/text";
import { cn } from "~/lib/utils";
import {
  weeklyGoalExtra,
  weeklyGoalProgress,
} from "~/lib/weekly-goal-progress";

interface WeeklyGoalProgressProps {
  /** The week's qualifying Workout Sessions. */
  count: number;
  /** The week's Weekly goal, a pip per workout of it. */
  goal: number;
  /** The Weekly streak; its badge is hidden at 0. */
  streak: number;
  /** Test ids for the progress text, the streak badge and each pip. */
  testIDs?: { pip?: string; progress?: string; streak?: string };
}

/**
 * A week against its Weekly goal: the progress text, with History's `+N`
 * past the goal, the Weekly streak's badge beside it, and a pip per workout
 * of the goal, filled up to the count. Shared by Arnold's Weekly goal card
 * and the Workout Summary's This Week, so the two can't drift. It reads
 * nothing for VoiceOver: each card says it in its own label.
 */
export const WeeklyGoalProgress = ({
  count,
  goal,
  streak,
  testIDs,
}: WeeklyGoalProgressProps) => {
  const { t } = useTranslation();
  const progress = weeklyGoalProgress(t, count, goal);
  const extra = weeklyGoalExtra(t, count, goal);
  const filled = Math.min(count, goal);

  return (
    <View className="gap-md">
      <View
        // Wrapping, so the streak moves under the progress at the largest
        // text sizes rather than being squeezed out.
        className="gap-x-sm flex-row flex-wrap items-center justify-between gap-y-1"
      >
        <Text
          className="text-body-emphasized shrink"
          testID={testIDs?.progress}
        >
          {extra ? `${progress} ${extra}` : progress}
        </Text>
        {streak > 0 ? (
          <Badge
            className="max-w-full"
            icon="flame.fill"
            testID={testIDs?.streak}
            variant="secondary"
          >
            <Text className="shrink">
              {t("history.streak.badge", { count: streak })}
            </Text>
          </Badge>
        ) : null}
      </View>
      <View className="flex-row gap-2">
        {Array.from({ length: goal }, (_, index) => index).map((index) => (
          <View
            className={cn(
              "h-2 flex-1 rounded-full",
              index < filled ? "bg-primary" : "bg-secondary"
            )}
            key={index}
            testID={testIDs?.pip}
          />
        ))}
      </View>
    </View>
  );
};
