/**
 * The real card registry, with `@fitme/core`'s lists as they'll be once the
 * old `workout` card and `show_workout` are dropped from them (ADR 0029): a
 * `show_workout` result a saved Conversation holds is still drawn as the
 * Routine card, and nothing announces `workout`.
 */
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

jest.mock("@fitme/core", () => {
  const core = jest.requireActual<typeof import("@fitme/core")>("@fitme/core");

  return {
    ...core,
    arnoldCards: core.arnoldCards.filter(({ id }) => id !== "workout"),
    arnoldToolNames: core.arnoldToolNames.filter(
      (name) => name !== "show_workout"
    ),
  };
});

describe("the card registry", () => {
  it("draws a show_workout result as the Routine card without the shared lists naming it", () => {
    expect(arnoldCardFor("show_workout")).toEqual({
      announced: false,
      Card: RoutineCard,
    });
  });

  it("draws a show_routine result as the same card", () => {
    expect(arnoldCardFor("show_routine")?.Card).toBe(RoutineCard);
  });

  it("announces routine and never workout", () => {
    expect(announcedArnoldCardIds()).toContain("routine");
    expect(announcedArnoldCardIds()).not.toContain("workout");
  });

  it("draws nothing for a tool it doesn't register", () => {
    expect(arnoldCardFor("display_workout_plan")).toBeUndefined();
    expect(arnoldCardFor("toString")).toBeUndefined();
  });
});
