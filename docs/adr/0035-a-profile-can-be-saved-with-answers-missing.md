---
status: accepted
date: 2026-12-23
---

# A Profile can be saved with answers missing

Onboarding gets a Skip button on every question, and Skip keeps what the User has already answered. Today a Profile can't exist without gender, age, height and weight. So those four become optional, like the Training preferences (ADR 0034), and every User who finishes or skips the questions gets a Profile. Only the measurement system is always set: it comes from the units the User picked, or from the phone's region when they never reached them. An answer counts only once the User has tapped Continue on its screen, so a wheel's starting value is never saved as if the User had chosen it.

A Plan can still be made without them. The planner doesn't ask for the missing ones, and Arnold works with what is there.

## Considered options

- **Optional answers (chosen).** The Profile says only what the User told us, and a skipper's weights are in their own unit from the first day.
- **No Profile until all four are answered.** No breaking change, but a skipper's answers are lost, and without a Profile every weight is shown in kilograms.
- **Fill the gaps with average values.** No breaking change either, but it stores answers the User never gave, and Arnold would read them as real.

## Consequences

- This is a breaking change to `/v1` responses, so it ships as ADR 0017's did: first an app build that handles unset answers, then a raised minimum app version, then the migration and the API change with their oasdiff allowlist entries. Half-filled Profiles are saved only after that, and Users on older builds have to update.
- Everything that shows or reads a Profile has to handle an unset answer: Edit Profile, Arnold's Profile card, and the Profile as Arnold and Third-party apps read it.
- A Profile no longer means that onboarding was answered in full.
