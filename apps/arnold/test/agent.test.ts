import { describe, expect, it } from "vitest";

import agent from "../agent/agent";

describe("agent configuration", () => {
  it("keeps an ended run's data for the plan's default period", () => {
    // Why: see the comment on `experimental` in agent/agent.ts.
    expect(agent.experimental?.workflow?.retention).toBe("default");
  });

  it("compacts to a text summary every model can read", () => {
    // Why: see the comment on `experimental.compaction` in agent/agent.ts.
    // Without a strategy, eve 1.7+ compacts an openai/ model's history into a
    // record only OpenAI can read.
    expect(agent.experimental?.compaction).toBeTypeOf("function");
  });
});
