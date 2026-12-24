import { goals } from "@fitme/core";
import type { Goal } from "@fitme/core";
import { useTranslation } from "react-i18next";
import type { SFSymbol } from "sf-symbols-typescript";

import { ChoiceQuestion } from "~/components/start/choice-question";
import { useChoiceLabels } from "~/lib/choices";

/** Each goal's symbol, as Figma's Goal question draws them. */
const GOAL_SYMBOLS: Record<Goal, SFSymbol> = {
  "fat-loss": "flame",
  "general-health-fitness": "heart.fill",
  "muscle-gain": "figure.strengthtraining.traditional",
  recomposition: "arrow.left.arrow.right.circle",
  "strength-performance": "dumbbell.fill",
};

const goalSymbol = (goal: Goal) => GOAL_SYMBOLS[goal];

/** The first onboarding question: the User's main goal. */
const GoalQuestionScreen = () => {
  const { t } = useTranslation();
  const labels = useChoiceLabels();

  return (
    <ChoiceQuestion
      caption={t("onboarding.questions.goal.caption")}
      icon={goalSymbol}
      label={labels.goal}
      options={goals}
      question="goal"
      title={t("onboarding.questions.goal.title")}
    />
  );
};

export default GoalQuestionScreen;
