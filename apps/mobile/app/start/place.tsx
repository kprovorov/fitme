import { places } from "@fitme/core";
import { useTranslation } from "react-i18next";

import { placeSymbol } from "~/components/plans/plan-symbols";
import { ChoiceQuestion } from "~/components/start/choice-question";
import { useChoiceLabels } from "~/lib/choices";

/** The onboarding question about where the User trains. */
const PlaceQuestionScreen = () => {
  const { t } = useTranslation();
  const labels = useChoiceLabels();

  return (
    <ChoiceQuestion
      caption={t("onboarding.questions.place.caption")}
      description={labels.placeDescription}
      icon={placeSymbol}
      label={labels.place}
      options={places}
      question="place"
      title={t("onboarding.questions.place.title")}
    />
  );
};

export default PlaceQuestionScreen;
