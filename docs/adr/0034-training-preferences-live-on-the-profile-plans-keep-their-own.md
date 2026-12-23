---
status: accepted
date: 2026-12-23
---

# Training preferences live on the Profile, and a Plan keeps its own copies

Onboarding asks how a User wants to train before they have a Plan: goal, experience level, training days a week, workout duration and place. A Plan already has the same five details. We save the answers on the Profile as the User's Training preferences, all of them optional, and leave the Plan's own details as they are. Arnold starts a new Plan from the preferences. After that the two are separate: changing a preference never changes a Plan, editing a Plan never changes a preference, and the Weekly goal still comes from the active Plan.

## Considered options

- **On the Profile, copied into a Plan (chosen).** The answers outlive a closed paywall, and Arnold and Third-party apps can read them in any Conversation. The same five names exist in two places and can differ.
- **Only in the first message to Arnold.** No migration, but the answers are lost when the User closes the paywall, which is when we most need them.
- **On the Profile, with Plans following it.** One value to keep, but changing a goal would rewrite Plans already in use, and a User can have several Plans for different places or goals.

## Consequences

- A Profile's goal and the active Plan's goal can disagree. That is expected: one says what the User wants, the other what the Plan was made for.
- Existing Profiles have none of the five, and we never fill them in from a Plan.
