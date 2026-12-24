import { MeasuredQuestion } from "~/components/start/measured-question";

/**
 * The onboarding question about the User's weight, in kilograms or pounds,
 * starting on 80 kg (176 lbs) for men and 65 kg (143 lbs) for women.
 */
const WeightQuestionScreen = () => <MeasuredQuestion question="weight" />;

export default WeightQuestionScreen;
