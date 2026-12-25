import {
  defaultToolOutputBudgetHarness,
  isHarness,
} from "eve/experimental/harness";
import type { HarnessDefinition } from "eve/experimental/harness";
import { describe, expect, it } from "vitest";

import agent from "../agent/agent";

/** The layers Arnold puts around eve's default harness, outermost first. */
const arnoldLayers = (): readonly HarnessDefinition[] => {
  const harness = agent.experimental?.harness;

  if (!isHarness(harness)) {
    throw new Error("Arnold no longer wraps eve's default harness");
  }

  return harness.layers;
};

type ToolResultStage = NonNullable<HarnessDefinition["toolResult"]>;

type ToolOutput = Awaited<ReturnType<ToolResultStage>>;

/** What the model is shown of a tool's output through `layers`, as eve runs them. */
const shownToModel = async (
  layers: readonly HarnessDefinition[],
  output: ToolOutput
): Promise<ToolOutput> => {
  // The budget layers only read the outcome, and share one context per call.
  const ctx = { outcome: "ok" } as never;

  const below = async (index: number): Promise<ToolOutput> => {
    const layer = layers[index];

    if (!layer) {
      return output;
    }

    const next = async () => await below(index + 1);

    return layer.toolResult ? await layer.toolResult(ctx, next) : await next();
  };

  return await below(0);
};

describe("agent configuration", () => {
  it("keeps an ended run's data for the plan's default period", () => {
    // Why: see the comment on `experimental.workflow` in agent/agent.ts.
    expect(agent.experimental?.workflow?.retention).toBe("default");
  });

  it("compacts to a text summary every model can read", () => {
    // Why: see the comment on `textCompaction()` in agent/agent.ts. Without a
    // layer of ours, eve 1.7+ compacts an openai/ model's history into a
    // record only OpenAI can read.
    const compacting = arnoldLayers().filter(
      ({ compact }) => compact !== undefined
    );

    expect(compacting).toHaveLength(1);
  });

  it("shows the model a big read whole, where eve's default would cut it", async () => {
    const sets = Array.from({ length: 1000 }, (_unused, order) => ({
      id: "4f1c2b9e-8a7d-4c3b-9f1e-2d6a5b7c8d9e",
      order,
      reps_completed: 8,
      weight_completed: 82.5,
    }));

    const output: ToolOutput = { type: "json", value: { sets } };
    const eveDefault = defaultToolOutputBudgetHarness.layers;

    await expect(shownToModel(eveDefault, output)).resolves.toMatchObject({
      type: "text",
      value: expect.stringContaining("[truncated]"),
    });
    await expect(
      shownToModel([...arnoldLayers(), ...eveDefault], output)
    ).resolves.toStrictEqual(output);
  });
});
