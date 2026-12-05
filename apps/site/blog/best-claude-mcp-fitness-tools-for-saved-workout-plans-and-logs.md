---
title: "Best Claude MCP Fitness Tools for Workout Plans and Logs"
summary: "Compare Hevy, Fitme, BodyPlan, and Strong for Claude workout plans and logs: saved routines, history access, write permissions, and MCP limits."
publishedAt: 2026-11-27
---

For Claude MCP fitness tools that work with saved workout plans and logs, consider **Hevy** for reading lifting history and saving routines, **Fitme** for managing plans and logging their planned sets, and **BodyPlan** for read-only reviews of existing plans and sessions. Strong users have a documented CSV-export route and unofficial MCP projects, not an official connection verified here. The right choice depends on where your records live and whether Claude needs to read them or change them.

**Disclosure:** This website belongs to Fitme. We reviewed provider documentation and a community repository on November 27, 2026; we did not test the connections hands-on. This is a use-case comparison, not a performance ranking. Availability and permissions can change.

## Which tools can read saved plans and write workout data?

A saved routine describes what you intend to do. A workout log records what you actually did. An MCP server can expose one, both, or different write permissions for each. Do not assume that “creates workouts” means “records completed sets.”

| Option | What Claude can read | What it can save | Main limitation |
| --- | --- | --- | --- |
| Hevy official MCP | Workouts, routines, and exercise-set history | Create or update routines and save multi-routine plans | Its published MCP tool list does not document completed-workout logging. [Hevy docs](https://mcp.hevy.com/docs) |
| Fitme custom MCP | Profile, plans, sessions, and exercise history | Manage plans; start sessions, log planned sets, and finish sessions | No adding or replacing exercises or adding sets during an open session. [Fitme tool guide](/mcp) |
| BodyPlan connector | Saved plans and logged sessions, subject to granted permissions | Nothing: the connection is read-only | Cannot edit plans or log workouts; included with BodyPlan Pro. [BodyPlan guide](https://bodyplan.com/mcp/) |
| Strong CSV export | The workout-history snapshot you upload | No automatic write-back through an uploaded file | Not MCP; requires fresh exports, and exported files cannot be imported back into Strong. [Strong help](https://help.strongapp.io/article/235-export-workout-data) |

_Published capabilities for plans and workout logs_

## When is Hevy a practical choice for Claude workout routines?

If your lifting history already lives in Hevy, its [official Claude connection](https://www.hevyapp.com/hevy-mcp/) avoids moving that history elsewhere. Hevy documents account sign-in and consent, history analysis, and creating or updating saved routines.

The [MCP documentation](https://mcp.hevy.com/docs) distinguishes workout retrieval, exercise history, and routine management. It supports proposed routines and plans with a save preview, plus direct saving when explicitly requested. Custom exercise creation is an exception: it saves immediately. Review changes rather than assuming every write has the same confirmation step.

Hevy's published MCP inventory does not list a tool for recording a completed workout. Its public API is a separate interface; an API capability is not automatically available through the official Claude connector. Hevy also documents routine and custom-exercise limits for free accounts. Check those limits before requesting a large program.

## When does Fitme fit a plans-and-logs workflow?

Fitme is an option for people using its [iPhone workout tracker](https://apps.apple.com/us/app/id6741153628) who want Claude to work with that account's training records. There is a [Claude directory listing](https://claude.ai/directory/fitme), while the separate [Fitme MCP guide](/mcp) documents the custom connection and its tool inventory.

That inventory includes reading saved plans and exercise history, creating and updating plans, starting a planned workout session, recording actual reps and weight for its planned sets, and finishing the session. These are saved training records, not just a program written in chat.

**The real limitation:** custom MCP cannot add, replace, or remove exercises, or add sets, during an open session. It also does not expose personal records or Arnold, Fitme's in-app AI. Custom access requires a compatible HTTP MCP client, OAuth 2.1, and admission by Clerk. The directory listing should not be treated as an independently verified inventory of every custom-MCP tool. See the [plugin overview](/plugins) for the distinction.

## When is BodyPlan's read-only connection preferable?

If you want analysis without account edits, [BodyPlan's connector](https://bodyplan.com/mcp/) is worth considering. It documents access to logged exercises, sets, reps, weights, and saved plans, with separately selected permissions. The connector is included with BodyPlan Pro and uses a hosted MCP endpoint with OAuth 2.1.

Its limitation is deliberate: no write operations are exposed. Claude can discuss a plan, but cannot create or edit one in BodyPlan or record a workout there. That is useful for a second opinion, not for saving a revised routine directly from chat.

## Is there a Strong MCP server for saved routines and logs?

We did not verify an official Strong MCP connector. An [unofficial community project, strong-mcp](https://github.com/jerhinesmith/strong-mcp), advertises reading workouts and templates and writing training data. Its README explicitly says it is not endorsed by Strong and uses a reverse-engineered private sync API. Some edit/delete operations are marked inferred.

That is not equivalent to a supported, hosted OAuth connector. It requires local setup and sensitive account tokens, and its advertised behavior was not tested here. Treat it as a developer project requiring review, not a default recommendation.

For occasional analysis, Strong documents [CSV export](https://help.strongapp.io/article/235-export-workout-data), and Claude supports [CSV uploads](https://support.claude.com/en/articles/8241126-upload-files-to-claude). This avoids copying every session, but provides a snapshot rather than live access or automatic routine write-back.

## How should you connect Claude and check its answers?

Use the provider's exact endpoint: Hevy documents `https://mcp.hevy.com/mcp`, Fitme documents `https://mcp.fitmeproject.com`, and BodyPlan documents `https://mcp.bodyplan.com/mcp`. Do not assume they share a URL pattern.

Follow [Anthropic's remote-connector instructions](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp): add or select the connector, authenticate, review permissions, and enable it for the conversation. Menu labels and workspace policies vary; organization users may need an owner to add it. A local Desktop server is a different setup from a hosted remote connector.

Start read-only: ask Claude to fetch a specific date range, name the sessions used, and compare prescribed sets with completed sets. Check exercise variants, units, missing sessions, and pagination. Only then request a change, review it, and confirm the saved result in your tracker. Never paste passwords or tokens into chat.

## Frequently asked questions

### Can Claude save a plan rather than just write one in chat?

Yes, when the connector exposes plan writes. Hevy documents routine and plan saving; Fitme documents plan management. BodyPlan's connector is read-only. See their linked tool guides above.

### Can Claude review lifting history without manual copying?

Yes. Hevy, Fitme, and BodyPlan document history reads through their connections. Claude still needs authorization and must actually retrieve the relevant records.

### Does MCP automatically give Claude permission to log sets?

No. MCP is the connection standard, not a shared feature list. Fitme documents planned-set logging; BodyPlan exposes no writes, and Hevy's published MCP list focuses on routines and history.

### Should I switch trackers just to use Claude?

Not necessarily. Start with your existing records and the least access you need. For Strong, a CSV may be enough. If Fitme's plan-based workflow suits you, see [Fitme's workout tracker and Coach](/). For ChatGPT instead, see our [workout-history integration comparison](/blog/best-workout-trackers-that-connect-training-history-to-chat-gpt).
