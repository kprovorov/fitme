import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { SymbolImage } from "~/components/symbol-image";
import { Text } from "~/components/ui/text";
import {
  ACTIVE_PLAN_QUERY_KEY,
  useActivePlanQuery,
} from "~/hooks/queries/plans";
import type { FullPlan } from "~/hooks/queries/plans";
import { useReadSinceFinish } from "~/hooks/read-since-finish";
import { nextRoutineOf } from "~/hooks/start-workout";

export const SUMMARY_NEXT_ROUTINE = "summary-next-routine";

/**
 * The celebration's Next row (Figma's Next Up Row, 2185:909): "Next:
 * <Routine>", naming the active Plan's Next Routine, the first of its
 * rotation. The finish moved the Routine just finished to the end, so the
 * cached Plan still names it first: the row shows only once the active Plan
 * has been read since the finish (`useReadSinceFinish`), and is left out
 * while that read is pending, when it fails, and with no active Plan (or one
 * with no Routine). It waits on nothing else, This Week's reads included.
 * A plain row with a symbol and text, its name wrapping; not a button.
 */
const SummaryNextRoutine = () => {
  const { t } = useTranslation();

  // The observer fetches; the row reads only what landed since the finish.
  useActivePlanQuery();

  const plan = useReadSinceFinish<FullPlan | null>(ACTIVE_PLAN_QUERY_KEY);

  const routine = plan ? nextRoutineOf(plan) : undefined;

  if (!routine) {
    return null;
  }

  return (
    <View
      accessible
      className="border-border border-continuous px-sm mx-sm flex-row items-center gap-3 rounded-2xl border py-3"
      testID={SUMMARY_NEXT_ROUTINE}
    >
      <SymbolImage
        className="text-body-emphasized text-foreground"
        name="figure.strengthtraining.traditional"
      />
      <Text className="text-body-emphasized text-foreground flex-1">
        {t("workoutSummary.nextRoutine", { routine: routine.name })}
      </Text>
    </View>
  );
};

export default SummaryNextRoutine;
