/**
 * The onboarding questions' order (FIT-1320, FIT-1324, FIT-1328): which are asked, each one's
 * place among all nine, where Continue leads and where Get started goes on.
 */
import { describe, expect, it } from "@jest/globals";

import type { OnboardingDraft } from "~/lib/onboarding-draft";
import {
  AFTER_QUESTIONS,
  AFTER_SIGN_IN,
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

const signedOut = { isSignedIn: false };

describe("the order", () => {
  it("asks all nine questions, in their order", () => {
    expect(askedQuestions).toEqual([
      "goal",
      "experience_level",
      "frequency",
      "workout_duration",
      "place",
      "gender",
      "age",
      "height",
      "weight",
    ]);
  });

  it("counts every question", () => {
    expect(QUESTION_COUNT).toBe(9);
    expect(askedQuestions.map(questionPosition)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9,
    ]);
  });

  it("goes on to the next question, then on past the last", () => {
    expect(stepAfter("goal", signedOut)).toBe("/start/experience");
    expect(stepAfter("experience_level", signedOut)).toBe("/start/days");
    expect(stepAfter("frequency", signedOut)).toBe("/start/length");
    expect(stepAfter("workout_duration", signedOut)).toBe("/start/place");
    expect(stepAfter("place", signedOut)).toBe("/start/gender");
    expect(stepAfter("gender", signedOut)).toBe("/start/age");
    expect(stepAfter("age", signedOut)).toBe("/start/height");
    expect(stepAfter("height", signedOut)).toBe("/start/weight");
    expect(stepAfter("weight", signedOut)).toBe(AFTER_QUESTIONS);
  });

  it("leaves the account step out for a User who has an account", () => {
    expect(stepAfter("goal", { isSignedIn: true })).toBe("/start/experience");
    expect(stepAfter("weight", { isSignedIn: true })).toBe(AFTER_SIGN_IN);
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

  it("goes on from height when only age is confirmed of the three", () => {
    expect(
      resumeSteps(
        draftWith({
          age: { confirmed: 30, picked: 30 },
          experience_level: { confirmed: "advanced", picked: "advanced" },
          frequency: { confirmed: 4, picked: 4 },
          gender: { confirmed: "male", picked: "male" },
          goal: { confirmed: "fat-loss", picked: "fat-loss" },
          height: { confirmed: null, picked: 180 },
          place: { confirmed: "home", picked: "home" },
          workout_duration: { confirmed: 60, picked: 60 },
        })
      ).at(-1)
    ).toBe("/start/height");
  });

  it("goes on past the questions once every one asked is confirmed", () => {
    expect(
      resumeSteps(
        draftWith({
          age: { confirmed: 30, picked: 30 },
          experience_level: { confirmed: "advanced", picked: "advanced" },
          frequency: { confirmed: 4, picked: 4 },
          gender: { confirmed: "male", picked: "male" },
          goal: { confirmed: "fat-loss", picked: "fat-loss" },
          place: { confirmed: "home", picked: "home" },
          height: { confirmed: 180, picked: 180 },
          weight: { confirmed: 82, picked: 82 },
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
      "/start/age",
      "/start/height",
      "/start/weight",
      AFTER_QUESTIONS,
    ]);
  });
});
