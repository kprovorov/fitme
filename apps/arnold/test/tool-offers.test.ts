import { readdirSync } from "node:fs";
import path from "node:path";

import { arnoldCardIds } from "@fitme/core/arnold";
import type { ArnoldCardId } from "@fitme/core/arnold";
import { describe, expect, it } from "vitest";

const EVE_DYNAMIC = Symbol.for("eve.dynamic");

type Resolver = (ctx: {
  messages: () => Promise<readonly unknown[]>;
}) => Promise<unknown>;

const isResolver = (value: unknown): value is Resolver =>
  typeof value === "function";

/** Every shared card id but the ones left out, which a build doesn't list. */
const cardsWithout = (...leftOut: readonly ArnoldCardId[]) =>
  arnoldCardIds.filter((id) => !leftOut.includes(id));

interface ClientContext {
  cards?: readonly ArnoldCardId[];
  language: string;
  timeZone: string;
}

const device = { language: "en", timeZone: "Europe/Kyiv" };

/**
 * Today's App Store build, and every one since 2.11.0, the minimum supported
 * version: every card, a Workout's under its old id `workout_session`.
 */
const appStoreBuild: ClientContext = {
  ...device,
  cards: cardsWithout("workout"),
};

/** The Workout build (ADR 0036): every card, a Workout's as `workout`. */
const workoutBuild: ClientContext = {
  ...device,
  cards: cardsWithout("workout_session"),
};

/** No build of ours: one that lists a Workout's card under both ids. */
const bothIdsBuild: ClientContext = { ...device, cards: cardsWithout() };

/** A build that sends no cards. */
const noCardsBuild: ClientContext = device;

/** The tools every build is offered, whatever cards it lists. */
const offeredToEveryBuild = [
  "activate_plan",
  "get_active_plan",
  "get_exercise_guide",
  "get_exercise_history",
  "get_lifetime_totals",
  "get_plan",
  "get_plans",
  "get_user_profile",
  "get_weekly_goal",
  "get_workouts_history",
  "list_exercise_notes",
  "search_exercises",
  "set_exercise_note",
  "update_user_profile",
];

/** The tools of the cards both App Store builds list. */
const offeredForSharedCards = [
  "propose_plan",
  "show_exercise_history",
  "show_exercises",
  "show_lifetime_totals",
  "show_plan",
  "show_profile",
  "show_routine",
  "show_weekly_goal",
];

const oldWorkoutTools = [
  "get_open_workout_session",
  "remove_set_from_workout_session",
  "set_workout_session_set_note",
];

const newWorkoutTools = [
  "get_open_workout",
  "remove_set_from_workout",
  "set_workout_set_note",
  "show_workout",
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
const offered = async (entry: unknown, clientContext: ClientContext) => {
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

/** The names of the tools a build is offered, in alphabetical order. */
const offeredNames = async (clientContext: ClientContext) => {
  const names: string[] = [];

  for (const [name, toolModule] of toolModules) {
    // oxlint-disable-next-line no-await-in-loop -- one resolve at a time keeps the list's order
    if ((await offered(toolModule.default, clientContext)) !== null) {
      names.push(name);
    }
  }

  return names;
};

describe("the tools a build is offered", () => {
  it("offers today's App Store build a Workout's tools under their old names, as before", async () => {
    await expect(offeredNames(appStoreBuild)).resolves.toStrictEqual(
      [
        ...offeredToEveryBuild,
        ...offeredForSharedCards,
        ...oldWorkoutTools,
        "show_workout_session",
      ].toSorted()
    );
  });

  it("offers a build that announces workout the new names and no old one", async () => {
    await expect(offeredNames(workoutBuild)).resolves.toStrictEqual(
      [
        ...offeredToEveryBuild,
        ...offeredForSharedCards,
        ...newWorkoutTools,
      ].toSorted()
    );
  });

  it("offers a build that lists both cards the new names only", async () => {
    await expect(offeredNames(bothIdsBuild)).resolves.toStrictEqual(
      await offeredNames(workoutBuild)
    );
  });

  it("offers a build that sends no cards the old names and no show tool", async () => {
    await expect(offeredNames(noCardsBuild)).resolves.toStrictEqual(
      [...offeredToEveryBuild, ...oldWorkoutTools].toSorted()
    );
  });

  it("offers every tool Arnold has to one of the two App Store builds", async () => {
    const names = [
      ...(await offeredNames(appStoreBuild)),
      ...(await offeredNames(workoutBuild)),
    ];

    expect([...new Set(names)].toSorted()).toStrictEqual(toolNames);
  });
});
