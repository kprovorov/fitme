import { experienceLevels } from "@fitme/core";
import { useTranslation } from "react-i18next";

import { LEVEL_SYMBOL } from "~/components/plans/plan-symbols";
import { ChoiceQuestion } from "~/components/start/choice-question";
import { useChoiceLabels } from "~/lib/choices";

const levelSymbol = () => LEVEL_SYMBOL;

/** The onboarding question about how long the User has been training. */
const ExperienceQuestionScreen = () => {
  const { t } = useTranslation();
  const labels = useChoiceLabels();

  return (
    <ChoiceQuestion
      caption={t("onboarding.questions.experience.caption")}
      description={labels.experienceLevelDescription}
      icon={levelSymbol}
      label={labels.experienceLevel}
      options={experienceLevels}
      question="experience_level"
      title={t("onboarding.questions.experience.title")}
    />
  );
};

export default ExperienceQuestionScreen;
