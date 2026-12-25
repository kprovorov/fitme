import type { Goal } from "@fitme/core";
import { createI18n } from "@fitme/i18n";
import { describe, expect, it } from "@jest/globals";

import {
  nearestWorkoutDurationStep,
  planFormStartOf,
  planRequestMessage,
  planRequestOf,
} from "~/lib/plan-request";
import { NO_TRAINING_PREFERENCES } from "~/lib/training-preferences";

const en = createI18n("en");
const uk = createI18n("uk");

describe("planRequestMessage", () => {
  it("writes the request Arnold gets, one line per answer", () => {
    expect(
      planRequestMessage(
        {
          experience_level: "beginner",
          frequency: 3,
          goal: "muscle-gain",
          place: "gym",
          workout_duration: 60,
        },
        en.t
      )
    ).toBe(
      [
        "Please create a workout plan for me with the following details:",
        "- Goal: Gain Muscle",
        "- Experience: Beginner",
        "- Workout duration: 60 minutes",
        "- Place: Gym",
        "- Frequency: 3 days per week",
      ].join("\n")
    );
  });

  it("names every goal, the new ones included", () => {
    const goalLine = (goal: Goal) =>
      planRequestMessage(
        {
          experience_level: "advanced",
          frequency: 5,
          goal,
          place: "home",
          workout_duration: 45,
        },
        en.t
      ).split("\n")[1];

    expect(goalLine("recomposition")).toBe("- Goal: Recomposition");
    expect(goalLine("strength-performance")).toBe(
      "- Goal: Strength & Performance"
    );
  });

  it("adds the note, in the App language", () => {
    expect(
      planRequestMessage(
        {
          experience_level: "beginner",
          frequency: 3,
          goal: "recomposition",
          note: "Більше пресу",
          place: "home",
          workout_duration: 75,
        },
        uk.t
      )
    ).toBe(
      [
        "Будь ласка, створи для мене план тренувань із такими параметрами:",
        "- Ціль: Рекомпозиція",
        "- Досвід: Початківець",
        "- Тривалість тренування: 75 хвилин",
        "- Місце: Вдома",
        "- Частота: 3 дні на тиждень",
        "- Додаткові примітки: Більше пресу",
      ].join("\n")
    );
  });
});

describe("planRequestOf", () => {
  it("asks with the answers exactly as they're saved", () => {
    const saved = {
      experience_level: "advanced",
      frequency: 5,
      goal: "recomposition",
      place: "home",
      workout_duration: 50,
    };

    expect(planRequestOf(saved)).toEqual(saved);
  });

  it("leaves out an answer that's missing or that this build doesn't know", () => {
    const request = planRequestOf({
      ...NO_TRAINING_PREFERENCES,
      frequency: 3,
      goal: "a-newer-goal",
    });

    expect(request).toEqual({ frequency: 3 });
    expect(planRequestMessage(request, en.t)).toBe(
      [
        "Please create a workout plan for me with the following details:",
        "- Frequency: 3 days per week",
      ].join("\n")
    );
  });
});

describe("nearestWorkoutDurationStep", () => {
  it.each([
    [30, 30],
    [37, 30],
    [38, 45],
    [50, 45],
    [53, 60],
    [105, 105],
    [119, 120],
    [1, 30],
    [180, 120],
  ])("takes %i minutes to %i", (saved, step) => {
    expect(nearestWorkoutDurationStep(saved)).toBe(step);
  });
});

describe("planFormStartOf", () => {
  it("starts as today without any Training preference", () => {
    expect(planFormStartOf(NO_TRAINING_PREFERENCES)).toEqual({
      place: "gym",
      workout_duration: 60,
    });
  });

  it("takes every saved answer", () => {
    expect(
      planFormStartOf({
        experience_level: "intermediate",
        frequency: 4,
        goal: "strength-performance",
        place: "home",
        workout_duration: 50,
      })
    ).toEqual({
      experience_level: "intermediate",
      frequency: 4,
      goal: "strength-performance",
      place: "home",
      workout_duration: 45,
    });
  });

  it("leaves out an answer the form can't offer", () => {
    expect(
      planFormStartOf({
        experience_level: "pro",
        frequency: 9,
        goal: "bulk",
        place: "park",
        workout_duration: 0,
      })
    ).toEqual({ place: "gym", workout_duration: 60 });
  });
});
