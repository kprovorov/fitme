/**
 * The real card registry over `@fitme/core`'s lists, which name `workout` and
 * `show_workout` again, now meaning a Workout (ADR 0036): the build doesn't
 * announce that card yet, and a `show_workout` result a saved Conversation
 * holds, from when the name meant a Routine (ADR 0029), is still drawn as the
 * Routine card.
 */
import { arnoldCards } from "@fitme/core";
import { describe, expect, it, jest } from "@jest/globals";

import {
  announcedArnoldCardIds,
  arnoldCardFor,
} from "~/components/chat/cards/lookup";
import { RoutineCard } from "~/components/chat/cards/routine-card";

// The cards' imports reach Clerk; the real SDK leaves a handle open.
jest.mock(
  "@clerk/expo",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-clerk")>(
      "~/test-utils/fake-clerk"
    ).clerkModule
);

describe("the card registry", () => {
  it("draws a saved show_workout result as the Routine card, though the shared lists give the name to a Workout", () => {
    expect(arnoldCards).toContainEqual({ id: "workout", tool: "show_workout" });
    expect(arnoldCardFor("show_workout")).toEqual({
      announced: false,
      Card: RoutineCard,
    });
  });

  it("draws a show_routine result as the same card", () => {
    expect(arnoldCardFor("show_routine")?.Card).toBe(RoutineCard);
  });

  it("announces routine and workout_session, and not workout yet", () => {
    expect(announcedArnoldCardIds()).toContain("routine");
    expect(announcedArnoldCardIds()).toContain("workout_session");
    expect(announcedArnoldCardIds()).not.toContain("workout");
  });

  it("draws nothing for a tool it doesn't register", () => {
    expect(arnoldCardFor("display_workout_plan")).toBeUndefined();
    expect(arnoldCardFor("toString")).toBeUndefined();
  });
});
