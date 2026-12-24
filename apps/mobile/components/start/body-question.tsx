import type { MeasurementSystem } from "@fitme/core";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { BodyWheel } from "~/components/start/body-wheel";
import { QuestionScreen } from "~/components/start/question-screen";
import { UnitTabs } from "~/components/start/unit-tabs";
import { unitSystemOf } from "~/lib/onboarding-body";
import type {
  BodyQuestion as Question,
  UnitSystem,
} from "~/lib/onboarding-body";

interface BodyQuestionProps {
  /** Changed from the summary, not asked on the way (`QuestionScreen`). */
  isChange?: boolean;
  onContinue: () => void;
  /** Called with a whole value the wheel moved to, in the units shown. */
  onPick: (value: number) => void;
  /** Switches the units of height and weight; age has none. */
  onSwitchUnits: (units: UnitSystem) => void;
  question: Question;
  /** The units height and weight are shown in. */
  system: MeasurementSystem;
  /** What the wheel stands on, in those units. */
  value: number;
}

const noUnits = () => null;

/**
 * Onboarding's age, height or weight on its wheel (Figma's Onboarding v2 /
 * Age, Height and Weight, Metric and Imperial), asked in its turn and opened
 * again from the summary: the unit tabs under the caption, one setting for
 * height and weight, then the wheel. It always stands on a value, so Continue
 * is on.
 */
export const BodyQuestion = ({
  isChange,
  onContinue,
  onPick,
  onSwitchUnits,
  question,
  system,
  value,
}: BodyQuestionProps) => {
  const { t } = useTranslation();

  return (
    <QuestionScreen
      accessory={
        question === "age" ? (
          // Height's tabs, unseen and out of reach, so the wheel lines up
          // with theirs at every text size.
          <View
            accessibilityElementsHidden
            className="opacity-0"
            importantForAccessibility="no-hide-descendants"
            pointerEvents="none"
          >
            <UnitTabs onChange={noUnits} question="height" units="metric" />
          </View>
        ) : (
          <UnitTabs
            onChange={onSwitchUnits}
            question={question}
            units={unitSystemOf(system)}
          />
        )
      }
      canContinue
      caption={
        question === "weight"
          ? t("onboarding.questions.weight.caption")
          : t("onboarding.questions.changeLater")
      }
      isChange={isChange}
      onContinue={onContinue}
      question={question}
      title={t(`onboarding.questions.${question}.title`)}
    >
      <BodyWheel
        onChange={onPick}
        question={question}
        system={system}
        value={value}
      />
    </QuestionScreen>
  );
};
