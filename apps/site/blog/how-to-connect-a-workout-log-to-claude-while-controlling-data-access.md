---
title: "Connect a Workout Log to Claude With Data Access Controls"
summary: "Connect your workout log to Claude with clear limits on reads, edits, and retention. Follow setup steps, review permissions, and learn how to disconnect."
publishedAt: 2026-12-01
---

**Connect a workout log to Claude through your tracker's official connector, review its account permissions, and disable unnecessary tools before requesting a small history summary.** For analysis without edits, block write tools where supported; otherwise use the available approval controls or share a selected workout excerpt instead. A request such as “only read last month's workouts” is an instruction, not an enforced restriction on what the connection can access.

**Disclosure:** This website belongs to Fitme — AI Gym Workout Tracker. This guide uses provider documentation checked on December 1, 2026, not hands-on interoperability testing. Claude's menus and controls vary by version, plan, and workspace policy.

## Which connection method fits your access needs?

Use your existing tracker's official documentation rather than choosing an unfamiliar server from a search result. [Anthropic warns that custom connectors can access and potentially modify data, and may not have been verified by Anthropic](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp).

| Method | Documented use | Control to check |
| --- | --- | --- |
| Hevy connector | Read training history and create or update routines. | Review write tools; analysis access does not mean read-only access. |
| Fitme connector or remote MCP | Read sessions and exercise history; manage plans and log planned sets. | No documented Fitme read-only scope; check Claude's tool controls. |
| Selected workout text | Analyze the information you paste without authorizing a tracker connection. | Remove private notes first; conversation retention still applies. |

_Ongoing connections versus a selected snapshot_

[Hevy documents both its connector and Copy Text sharing option](https://www.hevyapp.com/hevy-mcp/). [Fitme's MCP guide](/mcp) lists its tools and limits. A snapshot is useful when you want to choose the actual rows shared, rather than authorize broader account access.

## How do you connect the tracker on Claude web or Desktop?

Follow [Anthropic's connector instructions](https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities):

1. Open **Customize → Connectors** and find your tracker's official listing. Read its capabilities before selecting Connect or Install.
2. Complete the provider's sign-in and consent flow. Check the account and requested access. Do not paste passwords, access tokens, or API keys into a conversation.
3. If using a custom remote connector, choose **Add custom connector** or **Add → Custom → Web** and paste the provider's exact HTTPS endpoint. Review detected authentication settings; do not choose “No sign in” for a service that requires authentication.
4. Review tool permissions before enabling the connector from the conversation's **\+ → Connectors** menu.

A Team or Enterprise workspace may need an owner to add the connector first. A remote connector used from Desktop still connects through Anthropic's cloud, not solely on your computer; [Anthropic distinguishes it from local Desktop MCP configuration](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp).

For example, [Hevy's official Claude guide](https://www.hevyapp.com/features/hevy-claude/) describes authorizing through hevy.com. Fitme has a [Claude directory listing](https://claude.ai/directory/fitme); its documented custom endpoint is:

```text
https://mcp.fitmeproject.com
```

Fitme requires an existing account and a compatible HTTP MCP/OAuth client admitted by Clerk. Follow the [client-specific setup guide](/mcp); a documented setup method is not a guarantee that every client or workspace will connect.

## How can you allow analysis without allowing workout edits?

Separate **account authorization**, **tool permissions**, and **your request**. They solve different problems.

- **Account authorization** determines which records the service permits access to. It does not necessarily offer a read-only scope or a date filter.
- **Tool permissions** determine which operations Claude can invoke. For analysis, disable tools that create, update, activate, delete, log, or finish records where controls permit.
- **Your request** narrows the intended task. It does not replace either permission layer.

Anthropic documents disabling irrelevant tools and, for Team/Enterprise owners, organization-level **Blocked** controls. Where available, **Customize → Connectors → connector → Permissions → Always ask** makes Claude ask before that tool's use in chat and Cowork. It is rolling out gradually, is not fully supported in Research or Dispatch, and **Always allow overrides it**. Apply controls to every tool that can reach the same data, not just one. [Read Anthropic's approval guidance](https://support.claude.com/en/articles/13345190-get-started-with-claude-cowork).

Do not assume “Needs approval” always means a manual prompt: Auto mode can approve actions automatically. If the available controls cannot enforce your required boundary, do not connect; use a redacted excerpt instead.

## What should your first workout-history request say?

Start with a narrow, non-writing task:

> Use my workout connector to review my latest completed session. Show the date, exercise names, logged sets, reps, and weights with units. Do not create, update, log, finish, activate, or delete anything. Identify missing information instead of guessing. Ask before fetching unrelated history or profile data.

Inspect the tool requests and compare the response with your tracker. A tool can return more history than the prompt requests: Fitme's `get_exercise_history`, for example, returns every logged set for that exercise. Asking for four weeks does not make that tool a four-week-only permission. Its [tool reference](/mcp) explains the behavior.

Fitme is an option for people already using its [iPhone planner and workout log](/), but it has real limits: MCP cannot access personal records, streaks, or Arnold chat, and it cannot add or replace exercises inside an open session. Account-scoped access is not a documented read-only mode.

## Does disconnecting delete the training data already shared?

Treat stopping access and deleting copies as separate tasks:

1. Open **Customize → Connectors**, select the service, and disconnect or remove it. Check the provider's security settings for authorization revocation where offered. [Anthropic documents these revocation paths](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp).
2. Delete unwanted Claude conversations separately. Disconnecting is not a deletion request for earlier chats or your original workout log.
3. Review Claude's privacy settings. Anthropic's [consumer model-training policy](https://privacy.claude.com/en/articles/10023580-is-my-data-used-for-model-training) excludes raw connector content, but says data directly copied into a conversation may be included. That is not a promise of zero retention.

Anthropic's [consumer retention policy](https://privacy.claude.com/en/articles/10023548-how-long-do-you-store-my-data) describes deletion timelines and exceptions; commercial products have separate policies. Avoid blanket claims that every copy disappears immediately.

## What else do people ask?

### Can I connect a log without giving Claude my password?

OAuth-based connections use the provider's sign-in flow rather than asking you to send your password in chat. Still review what you authorize: sign-in security does not make a write-capable connection read-only.

### Can I restrict Claude to one exercise or date range?

Only if the provider or permission controls enforce that boundary. A prompt alone cannot. Share a selected excerpt when the connection offers broader access than you want.

### Is a connector safer than pasting a workout?

Neither is automatically safer. A connector provides ongoing access and may expose editing tools; pasted text avoids that authorization but becomes conversation content. Choose based on the data and actions you actually need.
