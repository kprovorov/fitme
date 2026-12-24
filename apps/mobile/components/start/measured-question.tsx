import { router } from "expo-router";

import { BodyQuestion } from "~/components/start/body-question";
import { useNavigateOnce } from "~/hooks/navigate-once";
import { useBodyAnswer } from "~/hooks/onboarding-body";
import { stepAfter } from "~/lib/onboarding-flow";

/**
 * Onboarding's height or weight question, asked in its turn (`BodyQuestion`).
 * It starts on the usual value for the gender confirmed before, so Continue
 * is on; the starting value is an answer only once Continue is tapped.
 */
export const MeasuredQuestion = ({
  question,
}: {
  question: "height" | "weight";
}) => {
  const { confirm, pick, picked, switchUnits, system } =
    useBodyAnswer(question);

  const navigateOnce = useNavigateOnce();

  const goOn = () =>
    navigateOnce(() => {
      confirm();
      router.push(stepAfter(question));
    });

  return (
    <BodyQuestion
      onContinue={goOn}
      onPick={pick}
      onSwitchUnits={switchUnits}
      question={question}
      system={system}
      value={picked}
    />
  );
};
