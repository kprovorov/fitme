import { defineAgent, defineDynamic } from "eve";
import {
  createToolOutputBudgetHarness,
  defineHarness,
  textCompaction,
} from "eve/experimental/harness";

import { arnoldModelSelection } from "./lib/models";
import { unsaidWeights } from "./lib/unsaid-weights";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export default defineAgent({
  // Only our own tools: no shell, file or web tools.
  defaultTools: false,
  experimental: {
    // Layers around eve's default harness, which stays (retries, prompt
    // cache, length continuation). Experimental in eve: check it on every bump.
    harness: defineHarness([
      // Compact to a text summary on every model, as eve did before 1.7. eve's
      // default compacts an openai/ model's history into an encrypted record
      // only OpenAI can read, and pins every later call to
      // `gateway.only: ["openai"]`: the User picks the model per turn, so a
      // Conversation compacted on GPT and then sent to Claude, Gemini or Grok
      // would lose what it had compacted, and GPT would lose its Azure and
      // Bedrock hosts.
      textCompaction(),
      // Show the model every tool's answer whole, until a compaction shortens
      // it. Since 1.26 eve cuts the middle out of one over 48,000 bytes, and
      // Arnold's reads go past that: ten Workouts are about 63 KB, and a
      // Plan cut short would lose the row ids a Plan Proposal sends back. The
      // turn's cost cap (hooks/turn-limits.ts) bounds what a big answer can
      // spend.
      createToolOutputBudgetHarness({ maxBytes: Number.POSITIVE_INFINITY }),
      // Has the model explain a saved new Plan's empty weights when it wrote
      // nothing beside the card.
      unsaidWeights,
    ]),
    // Keep an ended run's data for the plan's default period. Without this,
    // eve deletes a private session's run data as soon as its run ends, and
    // account deletion relies on a reset session's stream outliving the reset.
    workflow: {
      retention: "default",
    },
  },
  limits: {
    // A Conversation ends after 30 days without a message (an idle timeout
    // since eve 0.82); the next message the app sends needs a new one.
    sessionTimeoutMs: THIRTY_DAYS_MS,
  },
  // The client picks the model per turn (clientContext `{ model }`), from
  // arnoldModels only, and every call goes through AI Gateway (OIDC deployed,
  // AI_GATEWAY_API_KEY locally). eve resolves it before every model call, and
  // the client context is in the conversation it assembles for that call.
  model: defineDynamic(async (ctx) =>
    arnoldModelSelection(await ctx.messages())
  ),
});
