import { BodyQuestion } from "~/components/start/body-question";
import { useContinueQuestion } from "~/hooks/continue-question";
import { useBodyAnswer } from "~/hooks/onboarding-body";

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

  const goOn = useContinueQuestion(question, confirm);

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
