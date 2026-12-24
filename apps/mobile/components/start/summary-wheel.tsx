import type { MeasurementSystem } from "@fitme/core";
import { useQueryClient } from "@tanstack/react-query";
import { useLocales } from "expo-localization";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";

import { BodyQuestion } from "~/components/start/body-question";
import { useNavigateOnce } from "~/hooks/navigate-once";
import { changeProfile, useChangedProfile } from "~/hooks/profile-changes";
import type { Profile } from "~/hooks/queries/profiles";
import {
  convertBodyValue,
  STARTING_AGE,
  startingBodyValue,
  systemForUnits,
  wheelValue,
} from "~/lib/onboarding-body";
import type {
  BodyQuestion as Question,
  UnitSystem,
} from "~/lib/onboarding-body";
import { ONBOARDING_SUMMARY } from "~/lib/onboarding-flow";
import { genderOf, measurementSystemOf } from "~/lib/profile";

/** Where the wheel stands before it's touched, in `system`'s units. */
const startOf = (
  profile: Profile,
  question: Question,
  system: MeasurementSystem
): number => {
  const saved = profile[question];

  if (question === "age") {
    return saved ?? STARTING_AGE;
  }

  return saved === null
    ? startingBodyValue(question, genderOf(profile) ?? null, system)
    : convertBodyValue(question, saved, measurementSystemOf(profile), system);
};

const backToSummary = () => router.dismissTo(ONBOARDING_SUMMARY);

const Wheel = ({
  profile,
  question,
}: {
  profile: Profile;
  question: Question;
}) => {
  const queryClient = useQueryClient();
  const region = useLocales()[0]?.regionCode ?? null;
  const navigateOnce = useNavigateOnce();
  const savedSystem = measurementSystemOf(profile);
  const [system, setSystem] = useState(savedSystem);
  const [picked, setPicked] = useState<number | null>(null);
  const value = picked ?? startOf(profile, question, system);

  const switchUnits = (units: UnitSystem) => {
    const next = systemForUnits(units, system, region);
    setSystem(next);

    if (picked !== null && question !== "age") {
      setPicked(convertBodyValue(question, picked, system, next));
    }
  };

  const goBack = () =>
    navigateOnce(() => {
      const isUntouched =
        picked === null && system === savedSystem && profile[question] !== null;

      if (!isUntouched) {
        const answer = { [question]: wheelValue(question, value) };

        changeProfile(
          queryClient,
          question === "age"
            ? answer
            : { ...answer, measurement_system: system }
        );
      }

      backToSummary();
    });

  return (
    <BodyQuestion
      isChange
      onContinue={goBack}
      onPick={setPicked}
      onSwitchUnits={switchUnits}
      question={question}
      system={system}
      value={value}
    />
  );
};

/**
 * Age, height or weight opened from the onboarding summary: the same wheel as
 * in the questions, on the answer the summary shows. Nothing is kept until
 * Continue, which saves the whole value the wheel shows, a height or weight
 * together with its units, and goes back to the summary; the other one of the
 * two is then converted there too. Going back, or Continue with nothing
 * touched, changes nothing. With no Profile to change (a link) it's the
 * summary, which knows where to go.
 */
export const SummaryWheel = ({ question }: { question: Question }) => {
  const { profile } = useChangedProfile();
  const isMissing = !profile;

  // On focus, once the router is ready for a link that opened the app.
  useFocusEffect(
    useCallback(() => {
      if (isMissing) {
        backToSummary();
      }
    }, [isMissing])
  );

  return profile ? <Wheel profile={profile} question={question} /> : null;
};
