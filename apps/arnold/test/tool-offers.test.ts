import { readdirSync } from "node:fs";
import path from "node:path";

import { arnoldCardIds } from "@fitme/core/arnold";
import { describe, expect, it } from "vitest";

const EVE_DYNAMIC = Symbol.for("eve.dynamic");

type Resolver = (ctx: {
  messages: () => Promise<readonly unknown[]>;
}) => Promise<unknown>;

const isResolver = (value: unknown): value is Resolver =>
  typeof value === "function";

/**
 * The client context of the Routine build, the minimum supported version
 * (ADR 0029): every card but the Workout card's old name, the Plan Proposal
 * included.
 */
const routineBuild = {
  cards: arnoldCardIds.filter((card) => card !== "workout"),
  language: "en",
  timeZone: "Europe/Kyiv",
};

/**
 * Every tool the Routine build was offered before the tools only older
 * builds got were deleted (FIT-1029), in alphabetical order.
 */
const offeredToRoutineBuild = [
  "activate_plan",
  "get_active_plan",
  "get_exercise_guide",
  "get_exercise_history",
  "get_lifetime_totals",
  "get_open_workout_session",
  "get_plan",
  "get_plans",
  "get_user_profile",
  "get_weekly_goal",
  "get_workouts_history",
  "list_exercise_notes",
  "propose_plan",
  "remove_set_from_workout_session",
  "search_exercises",
  "set_exercise_note",
  "set_workout_session_set_note",
  "show_exercise_history",
  "show_exercises",
  "show_lifetime_totals",
  "show_plan",
  "show_profile",
  "show_routine",
  "show_weekly_goal",
  "show_workout_session",
  "update_user_profile",
];

const toolNames = readdirSync(new URL("../agent/tools/", import.meta.url))
  .filter((file) => path.extname(file) === ".ts")
  .map((file) => path.basename(file, ".ts"))
  .toSorted();

// Loaded once up front: a cold import of a tool's dependencies can outlast a
// test's timeout.
const toolModules = await Promise.all(
  toolNames.map(
    async (name) =>
      [
        name,
        (await import(`../agent/tools/${name}.ts`)) as { default: unknown },
      ] as const
  )
);

/**
 * What eve offers for a tool file's default export on a model call sent
 * `clientContext`: a `defineDynamic()` value resolved from the call's
 * messages (the tool, or `null` for none), or the tool itself.
 */
const offered = async (entry: unknown, clientContext: typeof routineBuild) => {
  const resolve: unknown =
    typeof entry === "object" && entry !== null
      ? Object.getOwnPropertyDescriptor(entry, EVE_DYNAMIC)?.value
      : undefined;

  if (!isResolver(resolve)) {
    return entry;
  }

  const message = {
    content: `Client context:\n${JSON.stringify(clientContext)}`,
    kind: "context.instruction",
    role: "user",
  };

  return await resolve({ messages: () => Promise.resolve([message]) });
};

describe("the tools the Routine build is offered", () => {
  it("are every tool Arnold has", () => {
    expect(toolNames).toStrictEqual(offeredToRoutineBuild);
  });

  it("are exactly the ones it was offered before", async () => {
    const offeredNames: string[] = [];

    for (const [name, toolModule] of toolModules) {
      // oxlint-disable-next-line no-await-in-loop -- one resolve at a time keeps the list's order
      if ((await offered(toolModule.default, routineBuild)) !== null) {
        offeredNames.push(name);
      }
    }

    expect(offeredNames).toStrictEqual(offeredToRoutineBuild);
  });
});
