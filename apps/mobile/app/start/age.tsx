import { BodyQuestion } from "~/components/start/body-question";
import { useContinueQuestion } from "~/hooks/continue-question";
import { useOnboardingAnswer } from "~/hooks/onboarding-answer";
import { STARTING_AGE } from "~/lib/onboarding-body";

const noUnits = () => null;

/**
 * The onboarding question about the User's age (Figma's Onboarding v2 /
 * Age): the wheel from 10 to 120 years, starting on 28, so Continue is on;
 * the starting value is an answer only once Continue is tapped. The wheel
 * sits where height's and weight's do, under the room their unit tabs take.
 */
const AgeQuestionScreen = () => {
  const { confirm, pick, picked } = useOnboardingAnswer("age", {
    startsOn: STARTING_AGE,
  });

  const goOn = useContinueQuestion("age", confirm);

  return (
    <BodyQuestion
      onContinue={goOn}
      onPick={pick}
      onSwitchUnits={noUnits}
      question="age"
      system="metric"
      value={picked ?? STARTING_AGE}
    />
  );
};

export default AgeQuestionScreen;
