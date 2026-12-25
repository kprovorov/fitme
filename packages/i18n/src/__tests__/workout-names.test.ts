import { appLanguages } from "@fitme/core";
import type { AppLanguage } from "@fitme/core";
import { describe, expect, it } from "vitest";

import { catalogs } from "..";

// What each language called the training beside its one word for a workout:
// mostly its "session", and in some another word (French's "séance" is its
// word for a workout, so there it was "entraînement").
const retiredWords: Readonly<Record<AppLanguage, RegExp>> = {
  ca: /sessi/iu,
  de: /einheit/iu,
  en: /session/iu,
  es: /sesi/iu,
  fr: /session|entraînement/iu,
  it: /sessi/iu,
  ja: /セッション/u,
  ko: /세션/u,
  nl: /sessie/iu,
  pl: /sesj/iu,
  "pt-BR": /sess/iu,
  "pt-PT": /sess/iu,
  uk: /занят|сесі/iu,
  "zh-Hans": /训练记录|会话/u,
  "zh-Hant": /訓練紀錄|會話/u,
};

// The app reads the Workout keys alone (ADR 0036). Each stands beside the
// Workout Session key it replaced until those leave the catalogs, so a text
// changed under one name has to change under the other. The old keys take the
// twins' test with them.
describe.each(appLanguages)("the %s Workout strings", (language) => {
  const {
    arnold,
    finishWorkout,
    history,
    workout,
    workoutExercise,
    ...catalog
  } = catalogs[language];

  it("have a twin for every Workout Session string, the same outside Arnold's card", () => {
    const { sessionFinished, ...editFailed } =
      catalog.workoutSession.editFailed;

    expect(workout).toStrictEqual({
      ...catalog.workoutSession,
      editFailed: { ...editFailed, workoutFinished: sessionFinished },
    });
    expect(workoutExercise).toStrictEqual(catalog.workoutSessionExercise);
    expect(Object.keys(arnold.cards.workout).toSorted()).toStrictEqual(
      Object.keys(arnold.cards.workoutSession).toSorted()
    );
  });

  it("never call the training a session", () => {
    const texts = JSON.stringify([
      arnold.cards.exerciseHistory.empty,
      arnold.cards.workout,
      finishWorkout,
      history.empty.body,
      workout,
      workoutExercise,
    ]);

    expect(texts).not.toMatch(retiredWords[language]);
  });
});
