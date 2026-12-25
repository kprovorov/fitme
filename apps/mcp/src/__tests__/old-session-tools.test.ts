import { describe, expect, it } from "vitest";

import { connect } from "./harness.js";
import frozen from "./old-session-tools.json" with { type: "json" };

/**
 * ChatGPT reviewed the seven Workout Session tools as `old-session-tools.json`
 * holds them (captured from `tools/list` before the Workout tools were added),
 * and it hides a new tool name until it's approved. So they stay exactly as
 * they are until they go, in one piece (ADR 0036). Never update the file for a
 * change of ours: only an SDK bump that lists every tool differently (its
 * `execution`, `$schema` or uuid pattern) is a reason to.
 */
describe("the seven old session tools", () => {
  it.each(frozen.map((tool) => [tool.name, tool] as const))(
    "%s is listed exactly as ChatGPT reviewed it",
    async (name, tool) => {
      const client = await connect();
      const { tools } = await client.listTools();

      const listed = tools.find((each) => each.name === name);

      // The SDK leaves `_meta` undefined, which JSON drops on the wire
      expect(listed).toStrictEqual({ ...tool, _meta: undefined });
    }
  );
});
