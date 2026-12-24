import { describe, expect, expectTypeOf, it } from "vitest";

import {
  arnoldCardIds,
  arnoldCards,
  arnoldToolNames,
  isArnoldCardId,
  isArnoldToolName,
} from "../arnold";
import type {
  ArnoldCardId,
  ArnoldClientContext,
  ArnoldToolName,
} from "../arnold";

describe("Arnold's cards", () => {
  it("lists the cards in order, each with its tool", () => {
    expect(arnoldCards).toStrictEqual([
      { id: "exercises", tool: "show_exercises" },
      { id: "routine", tool: "show_routine" },
      { id: "plan", tool: "show_plan" },
      { id: "workout_session", tool: "show_workout_session" },
      { id: "workout", tool: "show_workout" },
      { id: "profile", tool: "show_profile" },
      { id: "exercise_history", tool: "show_exercise_history" },
      { id: "weekly_goal", tool: "show_weekly_goal" },
      { id: "lifetime_totals", tool: "show_lifetime_totals" },
      { id: "plan_proposal", tool: "propose_plan" },
    ]);
    expect(arnoldCardIds).toStrictEqual(arnoldCards.map((card) => card.id));
  });

  it("has unique card ids and unique tools", () => {
    expect(new Set(arnoldCardIds).size).toBe(arnoldCardIds.length);
    expect(new Set(arnoldCards.map((card) => card.tool)).size).toBe(
      arnoldCards.length
    );
  });

  it("names every card's tool in the tool list", () => {
    for (const card of arnoldCards) {
      expect(arnoldToolNames).toContain(card.tool);
    }
  });

  it("tells a card id from anything else", () => {
    expect(isArnoldCardId("plan_proposal")).toBeTruthy();
    expect(isArnoldCardId("workout_session")).toBeTruthy();
    expect(isArnoldCardId("workout")).toBeTruthy();
    expect(isArnoldCardId("plan_card")).toBeFalsy();
    expect(isArnoldCardId(3)).toBeFalsy();
  });
});

describe("Arnold's tool names", () => {
  it("lists every tool once: the 26 Arnold has and the four Workout ones", () => {
    expect(arnoldToolNames).toHaveLength(30);
    expect(new Set(arnoldToolNames).size).toBe(arnoldToolNames.length);

    for (const read of [
      "get_plan",
      "get_exercise_history",
      "get_weekly_goal",
      "get_lifetime_totals",
    ]) {
      expect(arnoldToolNames).toContain(read);
    }
  });

  it.each([
    { newName: "show_workout", oldName: "show_workout_session" },
    { newName: "get_open_workout", oldName: "get_open_workout_session" },
    {
      newName: "remove_set_from_workout",
      oldName: "remove_set_from_workout_session",
    },
    {
      newName: "set_workout_set_note",
      oldName: "set_workout_session_set_note",
    },
  ])("names $newName beside $oldName", ({ newName, oldName }) => {
    expect(isArnoldToolName(newName)).toBeTruthy();
    expect(isArnoldToolName(oldName)).toBeTruthy();
  });

  it("names none of the tools Arnold no longer has", () => {
    for (const gone of [
      "add_exercise_to_workout",
      "add_set_to_exercise",
      "display_workout_plan",
      "remove_exercise_from_workout",
      "remove_set_from_exercise",
      "replace_exercise_in_workout",
      "update_set_recommendations",
    ]) {
      expect(isArnoldToolName(gone)).toBeFalsy();
    }
  });

  it("tells a tool name from anything else", () => {
    expect(isArnoldToolName("propose_plan")).toBeTruthy();
    expect(isArnoldToolName("log_set")).toBeFalsy();
    expect(isArnoldToolName(null)).toBeFalsy();
  });
});

describe("Arnold's client context", () => {
  it("types the names and the context's fields", () => {
    expectTypeOf<"plan">().toExtend<ArnoldCardId>();
    expectTypeOf<"routine">().toExtend<ArnoldCardId>();
    expectTypeOf<"workout">().toExtend<ArnoldCardId>();
    expectTypeOf<"propose_plan">().toExtend<ArnoldToolName>();
    expectTypeOf<"show_routine">().toExtend<ArnoldToolName>();
    expectTypeOf<"show_workout">().toExtend<ArnoldToolName>();

    // @ts-expect-error -- not a card id
    const card: ArnoldCardId = "plan_card";
    // @ts-expect-error -- not one of Arnold's tools
    const tool: ArnoldToolName = "log_set";
    // @ts-expect-error -- the old plan card's tool left the list
    const oldTool: ArnoldToolName = "display_workout_plan";
    expect([card, tool, oldTool]).toHaveLength(3);

    const oldBuild: ArnoldClientContext = { language: "en" };

    const newBuild: ArnoldClientContext = {
      cards: ["exercises", "plan_proposal"],
      language: "uk",
      model: "openai/gpt-6.1-terra",
      timeZone: "Europe/Kyiv",
    };

    // @ts-expect-error -- cards outside the list
    const wrongCard: ArnoldClientContext = { cards: ["chart"], language: "en" };
    expect([oldBuild, newBuild, wrongCard]).toHaveLength(3);
  });
});
