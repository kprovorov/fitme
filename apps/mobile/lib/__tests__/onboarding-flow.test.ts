/**
 * The onboarding questions' order (FIT-1320, FIT-1324): which are asked, each one's
 * place among all nine, where Continue leads and where Get started goes on.
 */
import { describe, expect, it } from "@jest/globals";

import type { OnboardingDraft } from "~/lib/onboarding-draft";
import {
  AFTER_QUESTIONS,
  askedQuestions,
  QUESTION_COUNT,
  questionPosition,
  resumeSteps,
  stepAfter,
} from "~/lib/onboarding-flow";

const draftWith = (answers: OnboardingDraft["answers"]): OnboardingDraft => ({
  answers,
  measurementSystem: null,
  ownerId: null,
  skippedFrom: null,
  updatedAt: 0,
});

describe("the order", () => {
  it("asks the questions built so far, in the order of all nine", () => {
    expect(askedQuestions).toEqual([
      "goal",
      "experience_level",
      "frequency",
      "workout_duration",
      "place",
      "gender",
    ]);
  });

  it("counts every question, built or not", () => {
    expect(QUESTION_COUNT).toBe(9);
    expect(askedQuestions.map(questionPosition)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("goes on to the next question asked, past the ones not built", () => {
    expect(stepAfter("goal")).toBe("/start/experience");
    expect(stepAfter("experience_level")).toBe("/start/days");
    expect(stepAfter("frequency")).toBe("/start/length");
    expect(stepAfter("workout_duration")).toBe("/start/place");
    expect(stepAfter("place")).toBe("/start/gender");
    expect(stepAfter("gender")).toBe(AFTER_QUESTIONS);
  });
});

describe("going on", () => {
  it("opens the first question with no draft", () => {
    expect(resumeSteps(null)).toEqual(["/start/goal"]);
  });

  it("goes on from the first question not confirmed, the earlier ones under it", () => {
    expect(
      resumeSteps(
        draftWith({
          experience_level: { confirmed: null, picked: "advanced" },
          goal: { confirmed: "fat-loss", picked: "fat-loss" },
          place: { confirmed: "gym", picked: "gym" },
        })
      )
    ).toEqual(["/start/goal", "/start/experience"]);
  });

  it("goes on from a question that starts on a value, never confirmed", () => {
    expect(
      resumeSteps(
        draftWith({
          experience_level: { confirmed: "advanced", picked: "advanced" },
          goal: { confirmed: "fat-loss", picked: "fat-loss" },
        })
      )
    ).toEqual(["/start/goal", "/start/experience", "/start/days"]);
  });

  it("goes on past the questions once every one asked is confirmed", () => {
    expect(
      resumeSteps(
        draftWith({
          experience_level: { confirmed: "advanced", picked: "advanced" },
          frequency: { confirmed: 4, picked: 4 },
          gender: { confirmed: "male", picked: "male" },
          goal: { confirmed: "fat-loss", picked: "fat-loss" },
          place: { confirmed: "home", picked: "home" },
          workout_duration: { confirmed: 60, picked: 60 },
        })
      )
    ).toEqual([
      "/start/goal",
      "/start/experience",
      "/start/days",
      "/start/length",
      "/start/place",
      "/start/gender",
      AFTER_QUESTIONS,
    ]);
  });
});
