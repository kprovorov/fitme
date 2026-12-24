import { useTranslation } from "react-i18next";

import { MeasuredQuestion } from "~/components/start/measured-question";

/**
 * The onboarding question about the User's height, in centimetres or in feet
 * and inches, starting on 178 cm (5 ft 10 in) for men and 165 cm (5 ft 5 in)
 * for women.
 */
const HeightQuestionScreen = () => {
  const { t } = useTranslation();

  return (
    <MeasuredQuestion
      caption={t("onboarding.questions.changeLater")}
      question="height"
    />
  );
};

export default HeightQuestionScreen;
