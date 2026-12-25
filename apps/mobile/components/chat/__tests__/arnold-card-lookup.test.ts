/**
 * The real card registry over `@fitme/core`'s lists: the build announces the
 * Workout card as `workout` (ADR 0036), and still registers
 * `show_workout_session`, its old name, for a saved Conversation's results.
 */
import { describe, expect, it, jest } from "@jest/globals";

import {
  announcedArnoldCardIds,
  arnoldCardFor,
} from "~/components/chat/cards/lookup";
import { RoutineCard } from "~/components/chat/cards/routine-card";
import { WorkoutSessionCard } from "~/components/chat/cards/workout-session-card";

// The cards' imports reach Clerk; the real SDK leaves a handle open.
jest.mock(
  "@clerk/expo",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-clerk")>(
      "~/test-utils/fake-clerk"
    ).clerkModule
);

describe("the card registry", () => {
  it("draws a saved show_workout_session result as the Workout card, never announcing it", () => {
    expect(arnoldCardFor("show_workout_session")).toEqual({
      announced: false,
      Card: WorkoutSessionCard,
    });
  });

  it("draws a show_routine result as the Routine card", () => {
    expect(arnoldCardFor("show_routine")?.Card).toBe(RoutineCard);
  });

  it("announces routine and workout, and never workout_session", () => {
    expect(announcedArnoldCardIds()).toContain("routine");
    expect(announcedArnoldCardIds()).toContain("workout");
    expect(announcedArnoldCardIds()).not.toContain("workout_session");
  });

  it("draws nothing for a tool it doesn't register", () => {
    expect(arnoldCardFor("display_workout_plan")).toBeUndefined();
    expect(arnoldCardFor("toString")).toBeUndefined();
  });
});
