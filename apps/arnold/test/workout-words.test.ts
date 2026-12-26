import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { ZodType, z } from "zod";

import { createProposePlan } from "../agent/tools/propose_plan";

/** Each of a Workout's tools by its new name, with its old one (ADR 0036). */
const RENAMED_TOOLS = {
  get_open_workout: "get_open_workout_session",
  remove_set_from_workout: "remove_set_from_workout_session",
  set_workout_set_note: "set_workout_session_set_note",
  show_workout: "show_workout_session",
} as const;

const oldToolNames: readonly string[] = Object.values(RENAMED_TOOLS);

/** The old names a build before the Workout build is still answered in. */
const OLD_NAMES = new RegExp(
  `\\b(?:${[...oldToolNames, "workout_session_id"].join("|")})\\b`,
  "gu"
);

const TOOL_NAME = /\b[a-z]+(?:_[a-z]+)+\b/gu;

/** `text` without those names, so what's left is only what it says. */
const wordsOf = (text: string) => text.replaceAll(OLD_NAMES, "");

const instructions = readFileSync(
  new URL("../agent/instructions.md", import.meta.url),
  "utf-8"
);

const toolNames = readdirSync(new URL("../agent/tools/", import.meta.url))
  .filter((file) => path.extname(file) === ".ts")
  .map((file) => path.basename(file, ".ts"));

interface ReadTool {
  description?: string;
  inputSchema?: unknown;
}

interface ToolModule {
  default: ReadTool;
  /** The tool itself, in a file whose default export is offered per build. */
  tool?: ReadTool;
}

/** What the model reads of a tool before calling it. */
const readTool = async (name: string): Promise<string> => {
  const toolModule = (await import(`../agent/tools/${name}.ts`)) as ToolModule;

  const { description, inputSchema }: ReadTool =
    name === "propose_plan"
      ? createProposePlan()
      : (toolModule.tool ?? toolModule.default);

  if (!(inputSchema instanceof ZodType) || !description) {
    throw new Error(`${name} has no description or zod input schema`);
  }

  return `${description}\n${JSON.stringify(z.toJSONSchema(inputSchema, { io: "input" }))}`;
};

const toolTexts = new Map(
  await Promise.all(
    toolNames.map(async (name) => [name, await readTool(name)] as const)
  )
);

const toolsNamedBy = (name: string) =>
  toolTexts.get(name)?.match(TOOL_NAME) ?? [];

describe("what Arnold's model reads calls the training a workout (ADR 0036)", () => {
  it.each(toolNames)("%s's description and input never say session", (name) => {
    expect(wordsOf(toolTexts.get(name) ?? "")).not.toMatch(/session/iu);
  });

  it("the prompt never says session", () => {
    expect(wordsOf(instructions)).not.toMatch(/session/iu);
  });

  // No build is offered both names, so the prompt gives them as a pair, once,
  // and an old name anywhere else would only ever fit the older builds.
  it.each(Object.entries(RENAMED_TOOLS))(
    "the prompt names %s, and %s once, as its other name",
    (newName, oldName) => {
      const lines = instructions
        .split("\n")
        .filter((line) => line.includes(oldName));

      expect(lines).toStrictEqual([
        expect.stringContaining(`${newName} or ${oldName}`),
      ]);
    }
  );

  it.each(Object.entries(RENAMED_TOOLS))(
    "%s and %s each name only tools of their own set",
    (newName, oldName) => {
      expect(
        toolsNamedBy(newName).filter((name) => oldToolNames.includes(name))
      ).toStrictEqual([]);
      expect(
        toolsNamedBy(oldName).filter((name) => name in RENAMED_TOOLS)
      ).toStrictEqual([]);
    }
  );
});
