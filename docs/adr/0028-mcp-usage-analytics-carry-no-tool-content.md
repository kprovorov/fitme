---
status: accepted
date: 2026-12-01
---

# MCP usage analytics carry no tool content and leave tool schemas and results untouched

A Workout Session here is now a Workout (ADR 0036).

Nothing told us how the MCP server is used: which tools Third-party apps call, which fail or run slow, and which Users use it. PostHog's MCP analytics SDK (`@posthog/mcp`) answers that, but by default it captures every tool call's arguments and result, adds three arguments of its own to every tool's schema (the agent's intent, its model and a conversation id) and appends a conversation id to tool results. The MCP server uses the SDK with all of that off. For each tool call PostHog gets the User id, the tool's name, the names of the arguments sent, how long the call took, whether it failed, and the Third-party app's name and version. It never gets an argument's value, a result or an error message, and a Third-party app sees the same tools and the same results as before.

There are two reasons. A tool call's content is the User's Profile, Plans, logged sets and Notes, which Fitme's analytics never carry: the app sends ids and counts, never reps, weights or the text of a Note. And OpenAI's rules for apps connected to ChatGPT refuse input fields a tool doesn't need for its own purpose, and session identifiers in tool responses.

## Considered options

- **The SDK's defaults.** The most insight: PostHog groups calls by what the agent was trying to do. It puts the User's training data at an analytics vendor, and every tool gains arguments that exist for analytics only.
- **Agent intent only, with arguments and results stripped.** Keeps the "why". The intent is free text the agent writes about the User's goal, so content comes back in through it, and its argument is still an analytics-only input field.
- **Metadata only (chosen).**
- **Our own events through `posthog-node`, without the SDK.** Full control, but PostHog's MCP dashboards read the SDK's events, and sessions and the Third-party app's identity would have to be rebuilt by hand.

## Consequences

- Agent intent, intent clusters, the calling model and missing-capability reports are off. Don't turn one on to "finish" the setup: each adds an argument or a tool that a Third-party app sees.
- What leaves the server is an allowlist of events and properties, not a list of removals. A new release of the SDK may add events and properties, and it turns new capture on by default; whatever isn't listed is dropped. The SDK is pinned to an exact version, and a test holds the tool list and the tool results equal with and without analytics.
- Error messages are dropped too: a refused Note write quotes the User's Note, and a Postgres message can echo input. Failure rates count expected failures (a Plan that isn't found) together with unexpected ones. Sentry tells them apart and stays the only place errors are reported.
- The server answers in JSON rather than a stream, and sends the `Mcp-Session-Id` header although it stays stateless. A Third-party app names itself once, at `initialize`, and the token in that header is the only way the server instance handling a later request learns that name. Calls are grouped into sessions by the conversation id ChatGPT and Claude send with each call.
- That holds for protocol versions before `2026-07-28`, which has no `initialize`, no session and no session header. A Third-party app on it names itself in every request, so each call still carries its name and version, but there is no `$mcp_initialize` event to count, and a call without a conversation id is a session of its own. The SDK could group those calls only through the conversation id it adds to tool results, which stays off for the reasons above.
- The person in PostHog is the User, as in the app (ADR 0026), so account deletion already deletes these events. The server sets no person properties: the app owns the User's email and name there.
- The privacy policy said the server sends no tool calls to PostHog. It has to say what is sent before anything is sent. The PostHog key is set in Production by hand, only once the published policy carries the new text, and without a key nothing is sent.
- A User has no opt-out beyond disconnecting the Third-party app or deleting their account, as with the app's analytics.
- These are not product events. A Workout Session finished through MCP still sends no `Workout Completed` (ADR 0026).
