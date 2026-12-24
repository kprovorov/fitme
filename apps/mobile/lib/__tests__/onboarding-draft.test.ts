import { beforeEach, describe, expect, it } from "@jest/globals";

import { storage } from "~/lib/mmkv";
import {
  claimOnboardingDraft,
  confirmedOnboardingAnswers,
  forgetOnboardingDraft,
  forgetOwnedOnboardingDraft,
  ONBOARDING_DRAFT_TTL_MS,
  readOnboardingDraft,
  updateOnboardingDraft,
  withAnswer,
  withMeasurementSystem,
  withoutSkip,
  withSkip,
} from "~/lib/onboarding-draft";

const DRAFT_KEY = "onboarding.draft.v1";
const DAY_MS = 24 * 60 * 60 * 1000;

/** The controlled clock every rule is read on: 2026-12-24 at noon UTC. */
const T0 = Date.UTC(2026, 11, 24, 12);

beforeEach(() => {
  storage.clearAll();
});

/** The draft as a new MMKV instance would read it: what survives a restart. */
const afterRestart = (userId: string | null, now: number) =>
  readOnboardingDraft(userId, now);

describe("the onboarding draft", () => {
  it("is none until something is answered", () => {
    expect(readOnboardingDraft(null, T0)).toBeNull();
  });

  it("reads its answers back after a restart, telling confirmed from picked", () => {
    updateOnboardingDraft(
      null,
      (draft) =>
        withAnswer(
          withAnswer(draft, "goal", "strength-performance", {
            confirmed: true,
          }),
          "experience_level",
          "beginner",
          { confirmed: false }
        ),
      T0
    );

    const draft = afterRestart(null, T0 + 1000);

    expect(draft?.answers).toEqual({
      experience_level: { confirmed: null, picked: "beginner" },
      goal: {
        confirmed: "strength-performance",
        picked: "strength-performance",
      },
    });
    expect(draft && confirmedOnboardingAnswers(draft)).toEqual({
      age: null,
      experience_level: null,
      frequency: null,
      gender: null,
      goal: "strength-performance",
      height: null,
      place: null,
      weight: null,
      workout_duration: null,
    });
  });

  it("keeps a confirmed answer when another is only picked over it", () => {
    updateOnboardingDraft(
      null,
      (draft) => withAnswer(draft, "frequency", 4, { confirmed: true }),
      T0
    );

    const draft = updateOnboardingDraft(
      null,
      (current) => withAnswer(current, "frequency", 6, { confirmed: false }),
      T0
    );

    expect(draft.answers.frequency).toEqual({ confirmed: 4, picked: 6 });
    expect(confirmedOnboardingAnswers(draft).frequency).toBe(4);

    const confirmedAgain = updateOnboardingDraft(
      null,
      (current) => withAnswer(current, "frequency", 6, { confirmed: true }),
      T0
    );

    expect(confirmedAgain.answers.frequency).toEqual({
      confirmed: 6,
      picked: 6,
    });
  });

  it("remembers Skip and the question it was tapped on, until taken back", () => {
    updateOnboardingDraft(null, (draft) => withSkip(draft, "age"), T0);

    expect(afterRestart(null, T0)?.skippedFrom).toBe("age");

    updateOnboardingDraft(null, withoutSkip, T0);

    expect(afterRestart(null, T0)?.skippedFrom).toBeNull();
  });

  describe("7 days after its last change", () => {
    it("reads as empty, and is gone", () => {
      updateOnboardingDraft(
        null,
        (draft) => withAnswer(draft, "place", "gym", { confirmed: true }),
        T0
      );

      expect(
        readOnboardingDraft(null, T0 + ONBOARDING_DRAFT_TTL_MS - 1)
      ).not.toBeNull();
      expect(
        readOnboardingDraft(null, T0 + ONBOARDING_DRAFT_TTL_MS)
      ).toBeNull();
      expect(storage.getString(DRAFT_KEY)).toBeUndefined();
    });

    it("starts again with each change", () => {
      updateOnboardingDraft(
        null,
        (draft) => withAnswer(draft, "place", "gym", { confirmed: true }),
        T0
      );
      updateOnboardingDraft(
        null,
        (draft) => withAnswer(draft, "gender", "female", { confirmed: true }),
        T0 + 6 * DAY_MS
      );

      const draft = readOnboardingDraft(null, T0 + 12 * DAY_MS);

      expect(draft?.updatedAt).toBe(T0 + 6 * DAY_MS);
      expect(draft && confirmedOnboardingAnswers(draft)).toMatchObject({
        gender: "female",
        place: "gym",
      });
    });

    it("isn't changed into a new draft: a change after it starts empty", () => {
      updateOnboardingDraft(
        null,
        (draft) => withAnswer(draft, "place", "gym", { confirmed: true }),
        T0
      );

      const draft = updateOnboardingDraft(
        null,
        (current) => withAnswer(current, "age", 30, { confirmed: true }),
        T0 + 8 * DAY_MS
      );

      expect(draft.answers).toEqual({ age: { confirmed: 30, picked: 30 } });
    });

    it("isn't started again by a User taking it", () => {
      updateOnboardingDraft(
        null,
        (draft) => withAnswer(draft, "place", "home", { confirmed: true }),
        T0
      );

      claimOnboardingDraft("user_a", T0 + 6 * DAY_MS);

      expect(readOnboardingDraft("user_a", T0 + 7 * DAY_MS)).toBeNull();
    });
  });

  describe("its owner", () => {
    it("is nobody before there is an account, and anyone may read it", () => {
      updateOnboardingDraft(
        null,
        (draft) => withAnswer(draft, "goal", "fat-loss", { confirmed: true }),
        T0
      );

      expect(readOnboardingDraft(null, T0)?.ownerId).toBeNull();
      expect(readOnboardingDraft("user_a", T0)?.ownerId).toBeNull();
    });

    it("is the User who signs in and takes it, and nobody else reads it", () => {
      updateOnboardingDraft(
        null,
        (draft) => withAnswer(draft, "goal", "fat-loss", { confirmed: true }),
        T0
      );

      expect(claimOnboardingDraft("user_a", T0)?.ownerId).toBe("user_a");
      expect(readOnboardingDraft("user_a", T0)?.answers.goal?.confirmed).toBe(
        "fat-loss"
      );
      expect(readOnboardingDraft("user_b", T0)).toBeNull();
      expect(readOnboardingDraft(null, T0)).toBeNull();
      expect(claimOnboardingDraft("user_b", T0)).toBeNull();
      expect(readOnboardingDraft("user_a", T0)?.ownerId).toBe("user_a");
    });

    it("is the signed-in User who writes an unowned draft", () => {
      updateOnboardingDraft(
        null,
        (draft) => withAnswer(draft, "age", 28, { confirmed: false }),
        T0
      );

      const draft = updateOnboardingDraft(
        "user_a",
        (current) => withAnswer(current, "age", 31, { confirmed: true }),
        T0
      );

      expect(draft.ownerId).toBe("user_a");
      expect(draft.answers.age).toEqual({ confirmed: 31, picked: 31 });
      expect(readOnboardingDraft("user_b", T0)).toBeNull();
    });

    it("never hands another User's answers to whoever writes next", () => {
      updateOnboardingDraft(
        "user_a",
        (draft) => withAnswer(draft, "weight", 80, { confirmed: true }),
        T0
      );

      const draft = updateOnboardingDraft(
        "user_b",
        (current) => withAnswer(current, "age", 40, { confirmed: true }),
        T0
      );

      expect(draft.ownerId).toBe("user_b");
      expect(draft.answers).toEqual({ age: { confirmed: 40, picked: 40 } });
      expect(readOnboardingDraft("user_a", T0)).toBeNull();
    });
  });

  describe("on sign-out", () => {
    it("deletes a draft that belongs to someone", () => {
      updateOnboardingDraft(
        "user_a",
        (draft) => withAnswer(draft, "goal", "fat-loss", { confirmed: true }),
        T0
      );

      forgetOwnedOnboardingDraft();

      expect(storage.getString(DRAFT_KEY)).toBeUndefined();
    });

    it("keeps the one being filled in before there is an account", () => {
      updateOnboardingDraft(
        null,
        (draft) => withAnswer(draft, "goal", "fat-loss", { confirmed: true }),
        T0
      );

      forgetOwnedOnboardingDraft();

      expect(readOnboardingDraft(null, T0)).not.toBeNull();
    });
  });

  it("is deleted once saved", () => {
    updateOnboardingDraft(
      "user_a",
      (draft) => withAnswer(draft, "goal", "fat-loss", { confirmed: true }),
      T0
    );

    forgetOnboardingDraft();

    expect(readOnboardingDraft("user_a", T0)).toBeNull();
  });

  describe("an unreadable or older-format draft", () => {
    const valid = {
      answers: { goal: { confirmed: "fat-loss", picked: "fat-loss" } },
      measurementSystem: null,
      ownerId: null,
      skippedFrom: null,
      updatedAt: T0,
    };

    it.each([
      ["text that isn't JSON", "{not json"],
      ["JSON that isn't a draft", JSON.stringify([1, 2, 3])],
      ["an unknown field", JSON.stringify({ ...valid, version: 0 })],
      [
        "an older answer shape",
        JSON.stringify({
          ...valid,
          answers: { goal: { confirmed: true, value: "fat-loss" } },
        }),
      ],
      [
        "a value outside its list",
        JSON.stringify({
          ...valid,
          answers: { goal: { confirmed: null, picked: "bulk" } },
        }),
      ],
      [
        "an age out of bounds",
        JSON.stringify({
          ...valid,
          answers: { age: { confirmed: 4, picked: 4 } },
        }),
      ],
      [
        "a height without its units",
        JSON.stringify({
          ...valid,
          answers: { height: { confirmed: 178, picked: 178 } },
        }),
      ],
    ])("counts %s as none, never throwing", (_, raw) => {
      storage.set(DRAFT_KEY, raw);

      expect(readOnboardingDraft(null, T0)).toBeNull();
      expect(() => claimOnboardingDraft("user_a", T0)).not.toThrow();
      expect(() => forgetOwnedOnboardingDraft()).not.toThrow();

      const draft = updateOnboardingDraft(
        null,
        (current) => withAnswer(current, "age", 30, { confirmed: true }),
        T0
      );

      expect(draft.answers).toEqual({ age: { confirmed: 30, picked: 30 } });
    });
  });

  describe("height and weight", () => {
    const metricDraft = () =>
      updateOnboardingDraft(
        null,
        (draft) =>
          withAnswer(
            withAnswer(withMeasurementSystem(draft, "metric"), "height", 178, {
              confirmed: true,
            }),
            "weight",
            80,
            { confirmed: false }
          ),
        T0
      );

    it("are kept raw with the units they're in", () => {
      metricDraft();

      const draft = afterRestart(null, T0);

      expect(draft?.measurementSystem).toBe("metric");
      expect(draft?.answers.height).toEqual({ confirmed: 178, picked: 178 });
      expect(draft?.answers.weight).toEqual({ confirmed: null, picked: 80 });
    });

    it("are converted when the units change, each keeping whether it was confirmed", () => {
      metricDraft();

      const imperial = updateOnboardingDraft(
        null,
        (draft) => withMeasurementSystem(draft, "us"),
        T0
      );

      expect(imperial.measurementSystem).toBe("us");
      expect(imperial.answers.height).toEqual({
        confirmed: 70.08,
        picked: 70.08,
      });
      expect(imperial.answers.weight).toEqual({
        confirmed: null,
        picked: 176.37,
      });

      const back = updateOnboardingDraft(
        null,
        (draft) => withMeasurementSystem(draft, "metric"),
        T0
      );

      expect(back.answers.height?.picked).toBe(178);
      expect(back.answers.weight?.picked).toBe(80);
    });

    it("stay as they are between us and uk, which share their units", () => {
      updateOnboardingDraft(
        null,
        (draft) =>
          withAnswer(withMeasurementSystem(draft, "us"), "weight", 176, {
            confirmed: true,
          }),
        T0
      );

      const uk = updateOnboardingDraft(
        null,
        (draft) => withMeasurementSystem(draft, "uk"),
        T0
      );

      expect(uk.measurementSystem).toBe("uk");
      expect(uk.answers.weight).toEqual({ confirmed: 176, picked: 176 });
    });
  });
});
