import { appLanguages } from "@fitme/core";
import type { AppLanguage } from "@fitme/core";
import { describe, expect, it } from "vitest";

import { catalogs } from "..";
import type { Catalog } from "..";
import { isCatalogSection } from "../check";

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

// The status lines of Arnold's four old tools stay while core's tool list
// names them (arnold-status.test.ts holds the two equal), and leave with it.
const oldToolLines = [
  "arnold.status.tools.get_open_workout_session",
  "arnold.status.tools.remove_set_from_workout_session",
  "arnold.status.tools.set_workout_session_set_note",
  "arnold.status.tools.show_workout_session",
];

const keyPaths = (section: Catalog): string[] =>
  Object.entries(section).flatMap(([key, value]) =>
    isCatalogSection(value)
      ? keyPaths(value).map((nested) => `${key}.${nested}`)
      : [key]
  );

// The training is a Workout (ADR 0036): no key in the catalog says otherwise,
// nor do the texts that once called it a session. Other texts may use those
// words for something else, such as a sign-in session.
describe.each(appLanguages)("the %s Workout strings", (language) => {
  it("have no key naming a session but Arnold's four old tools", () => {
    expect(
      keyPaths(catalogs[language])
        .filter((key) => /session/iu.test(key))
        .toSorted()
    ).toStrictEqual(oldToolLines);
  });

  it("never call the training a session", () => {
    const { arnold, finishWorkout, history, workout, workoutExercise } =
      catalogs[language];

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
