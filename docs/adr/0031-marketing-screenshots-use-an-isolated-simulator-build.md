---
status: accepted
date: 2026-12-13
---

# Marketing screenshots use an isolated simulator build

The [previous capture](../../marketing/screenshots/README.md#captures) required a development User, database changes and live Arnold replies in each App language. Repeating it after a UI change could also change the training data, wording and visible media. A marketing refresh should reproduce the same [Scenes](../../GLOSSARY.md#marketing-screenshots) on the current UI.

Use Maestro on GitHub Actions to drive a dedicated Release build for the iOS simulator. The app renders its real screens, navigation, translations, cards and media. A local fixture server supplies deterministic training data and handcrafted Arnold Conversations. Each Scene starts independently with simulated identity and subscription state, a controlled clock and a chosen frame for each visible video. Pin the private Library revision and cache the required media by content.

## Isolation

The capture build has a separate bundle identifier. Production builds exclude the fixture adapters and capture controls. No runtime setting, deep link or launch argument can turn a production app into the capture build. The capture app talks only to the local fixture server and never signs into a real account, calls a live model, makes purchases or sends telemetry. Missing fixtures fail the capture.

Only a manual run from `main` can use the private inputs. Keep credentials, the supplied email, private Library files and raw diagnostics out of published artifacts and repository changes.

## Consequences

The [capture workflow](../research/mobile-screenshot-automation.md#agreed-scope-2026-12-13) verifies presentation. [End-to-end tests](../../.github/workflows/e2e.yml) still exercise real service integrations. When a service contract changes, maintain the fixtures with it. When a translation no longer fits, report the failed Scene and preserve the app's layout.
