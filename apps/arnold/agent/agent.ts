import { defineAgent, defineDynamic } from "eve";
import { textCompaction } from "eve/experimental/compaction";

import { arnoldModelSelection } from "./lib/models";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export default defineAgent({
  // Only our own tools: no shell, file or web tools.
  defaultTools: false,
  // Keep an ended run's data for the plan's default period. Without this,
  // eve deletes a private session's run data as soon as its run ends, and
  // account deletion relies on a reset session's stream outliving the reset.
  experimental: {
    // Compact to a text summary on every model, as eve did before 1.7. eve's
    // default compacts an openai/ model's history into an encrypted record only
    // OpenAI can read, and pins every later call to `gateway.only: ["openai"]`:
    // the User picks the model per turn, so a Conversation compacted on GPT and
    // then sent to Claude, Gemini or Grok would lose what it had compacted, and
    // GPT would lose its Azure and Bedrock hosts. Experimental in eve: check it
    // on every bump.
    compaction: textCompaction(),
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
