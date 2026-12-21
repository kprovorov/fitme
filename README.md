# Fitme

The monorepo behind [Fitme](https://fitmeproject.com), an AI workout planner and tracker: the iOS app, Arnold (Fitme's AI), the backend services and the web apps, on pnpm and Turborepo.

Users sign in with [Clerk](https://clerk.com). Data lives in Supabase Postgres, reached only by the Node apps through `@fitme/db` (row-level security reads the Clerk id); the mobile and web apps reach a User's data through the Public API with their Clerk session token. Supabase's Data API is switched off, there is no Supabase Auth and there are no Supabase Edge Functions.

## Layout

| Workspace | Package | What it is |
| --- | --- | --- |
| `apps/mobile` | `@fitme/mobile` | Expo / React Native app (expo-router, uniwind, RevenueCat, Sentry) |
| `apps/arnold` | `@fitme/arnold` | Arnold, Fitme's AI: an [EVE](https://www.npmjs.com/package/eve) agent, models through Vercel AI Gateway |
| `apps/api` | `@fitme/api` | Hono REST API (client config, Arnold model list) |
| `apps/jobs` | `@fitme/jobs` | Scheduled jobs: private functions on Vercel Schedules |
| `apps/mcp` | `@fitme/mcp` | MCP server (Streamable HTTP, Clerk OAuth) for ChatGPT and other MCP clients |
| `apps/webhooks` | `@fitme/webhooks` | Hono app receiving third-party webhooks (Clerk account deletion) |
| `apps/web` | `@fitme/web` | Next.js web app (account area) |
| `apps/site` | `@fitme/site` | Next.js marketing site |
| `packages/core` | `@fitme/core` | Domain models, labels, formatters, pure helpers |
| `packages/design-tokens` | `@fitme/design-tokens` | Design tokens and text styles, one Tailwind v4 CSS file |
| `packages/supabase` | `@fitme/supabase` | Supabase project (migrations, pgTAP tests) and generated DB types |
| `packages/db` | `@fitme/db` | `asUser` / `withService`: the only way backend apps reach Postgres |
| `packages/observability` | `@fitme/observability` | Errors and traces (Sentry) with shared privacy rules |
| `packages/rate-limit` | `@fitme/rate-limit` | Per-caller rate limiter (Upstash Redis or in memory, fail open) |
| `packages/services` | `@fitme/services` | Business logic run inside an `asUser` / `withService` transaction |
| `packages/typescript-config` |  | Shared tsconfig presets |

[`AGENTS.md`](AGENTS.md) is the detailed reference: architecture, patterns, every environment variable and CI/CD. Decisions are in [`docs/adr/`](docs/adr), domain terms in [`GLOSSARY.md`](GLOSSARY.md).

## Running it locally

Needs Node 26, pnpm 12 and Docker (for the local Supabase stack).

```bash
pnpm install

pnpm db start            # local Supabase stack

pnpm dev:mobile          # expo start
pnpm ios                 # expo run:ios (also: pnpm android)
pnpm dev:web             # :3000
pnpm dev:site            # :3001
pnpm dev:mcp             # :3002
pnpm dev:api             # :3003
pnpm dev:webhooks        # :3004
pnpm dev:arnold          # :3005
pnpm jobs job:forgotten-workout-sessions # one run of the scheduled job, against the local stack
```

Apps get their env from Infisical `dev` when they start through `scripts/with-dev-env.sh` (`infisical login` first; AGENTS.md Commands has each app's command). Nothing is pulled to disk: worktree setup only writes `FITME_DATABASE_URL` for the checkout's own Supabase stack into the `.env` of `apps/api`, `apps/arnold`, `apps/jobs`, `apps/mcp` and `apps/webhooks`. Each app's `.env.example` lists what it reads, and AGENTS.md what each variable does; [Secrets](docs/agents/secrets.md) describes the flow.

Native Apple and Google sign-in also need provider registrations and public build configuration. See [Enable native sign-in on mobile](docs/agents/mobile-auth.md).

## Zed

Open the repository root in Zed after `pnpm install`, then install **Oxc** from `zed: extensions`. TypeScript (vtsls) and Tailwind CSS support are built into Zed. The checked-in [settings](.zed/settings.json) use Oxfmt on save, Oxlint safe fixes, and each app's Tailwind v4 CSS entry point for completions, including mobile's Uniwind classes.

Use `task: spawn` for the [project tasks](.zed/tasks.json): run individual apps, watch mobile or web tests, and check UI literals or translations. Start only the apps needed for your current work. Use React Native DevTools for the running Expo app and Xcode for native iOS debugging.

## Checks

```bash
pnpm check:local         # before pushing: lint, test and typecheck what changed since origin/main, capped to two heavy processes
pnpm test                # unit tests in every workspace
pnpm typecheck
pnpm check               # Ultracite (Oxlint + Oxfmt); pnpm fix applies its fixes
pnpm literal-check       # no color literals or arbitrary sizes in the UI
```

## App Store listing

The public listing text lives in [`apps/mobile/store.config.json`](apps/mobile/store.config.json) (EAS Metadata, all 15 Listing locales: `en-US`, `uk`, `es-ES`, `ca`, `de-DE`, `fr-FR`, `it`, `ja`, `ko`, `nl-NL`, `pl`, `pt-BR`, `pt-PT`, `zh-Hans` and `zh-Hant`), referenced by the production submit profile in `apps/mobile/eas.json`. Edit it through a PR, including every locale's `releaseNotes` for the next release. English is the source copy; every other locale is a localized version of it. ASO changes are separate. Omitted fields, such as an unset `promoText`, stay managed in App Store Connect. No emoji anywhere in it: App Store Connect rejects them, so `node scripts/app-store-screenshots.mjs check` fails on one, naming the locale, the field and the character. It runs on every PR touching the listing config (the App Store Screenshots workflow) and, as part of `prepare`, before every listing push.

Release runs from `main` build the release tag and wait for EAS auto-submit in the Build Mobile workflow's `build` job. Once it succeeds, the separate `listing` job checks out the same tag, stamps `apple.version` from the tag into the working copy so the listing targets that release's draft, stages the tag's App Store Screenshot sets into the listing config with `node scripts/app-store-screenshots.mjs prepare` (see [their README](marketing/screenshots/app-store/README.md#release); a problem fails the job before the push), and runs `eas metadata:push --profile production --non-interactive`. PRs never push metadata. The push does not submit the version for App Review; inspect the draft in App Store Connect before submitting it. Rebuilding an older tag without the store config skips metadata sync.

Authentication reuses the App Store Connect API key stored in EAS for production submissions, through the GitHub `production` environment's `EXPO_TOKEN` (Infisical `prod` `/GitHub`). The key needs App Manager access for metadata. Keep the private key, Key ID and Issuer ID in EAS credentials, never in this repo. Use EAS CLI 27.2.0 (the CI pin) or a compatible later version.

If someone edits the listing in App Store Connect, pull it before the next PR:

```bash
pnpm --filter @fitme/mobile exec eas metadata:pull --profile production --non-interactive
```

**Treat that export as private until cleaned:** EAS also downloads review contacts, demo credentials, screenshots and release settings. Keep only `configVersion`, the public `apple.copyright`, and `apple.info`'s public text fields before staging; do not commit `apple.review` or the downloaded `apps/mobile/store/` assets. Restore both locales and review the diff, since a pull overwrites the local file. To retry a failed metadata push, re-run only the failed `listing` job of that Build Mobile run ("Re-run failed jobs"): it pushes the tag's listing again and starts no EAS build or submission. Without CI, `scripts/release-ios-local.sh --listing-only <tag>` does the same from a Mac with the maintainer's EAS login. The local release fallback (`scripts/release-ios-local.sh <tag>`, for a month whose EAS build quota is used up) pushes the listing that way after its submit, Screenshot sets included (see `marketing/screenshots/app-store/README.md`). Confirm the version's draft, locale text and release notes afterward.

### Submitting for review

Release CI stops at the listing push: nothing submits the version for App Review, and nothing releases it after approval. Both are done by hand, once per release, either in [App Store Connect](https://appstoreconnect.apple.com) (Apps → Fitme, app id `6741153628`) or through the `asc` MCP server, a third-party App Store Connect server the maintainer connects with their own API key. A running agent thread doesn't load an MCP server added after it started: add `asc` first, then start a **fresh** thread for the submit. Its tools are found with `discover` (for example `discover({ text: "review submission" })`) and run with `execute`; the steps below name the Apple API resource each one uses.

Never write the demo account, its password, the review contact or anything else from App Review Information into the repo, a pull request, a Linear issue or a thread's summary: it lives in App Store Connect only.

1. **Find the build.** Submit the build the release tag produced: the EAS build the latest `v*` tag's Build Mobile run started, whose page on expo.dev shows its build number (EAS sets it, `autoIncrement`). It has finished processing when App Store Connect lists it under TestFlight → iOS Builds as ready (not Processing, not Invalid; through `asc`, the `builds` with `filter[app]=6741153628` and that `filter[version]`, `processingState` `VALID`). Then open the version's draft (iOS App → the version in Prepare for Submission, the same number as the tag, which the `listing` job named through `apple.version`) and check that its Build section shows that build; if it shows none or an older one, choose it there (`asc`: the `appStoreVersions` build relationship). Check the draft's text, release notes and screenshots while you're there.
2. **Check the demo account.** Read the sign-in from the draft's App Review Information and sign in with it on the build being submitted (TestFlight, or the App Store app): it must sign in on the production Clerk instance and show data, an active Plan on the Workout tab and finished Workout Sessions in History. If it can't, fix the account (or the notes) before submitting; App Review rejects a build it can't sign in to.
3. **Submit it.** In App Store Connect: on the version's page, Add for Review, then Submit to App Review, answering the export compliance and content questions if asked. Through `asc`: create a `reviewSubmissions` for the app with platform `IOS`, add the version to it as a `reviewSubmissionItems` (its `appStoreVersion` relationship), then update the submission with `submitted: true`. The version then reads Waiting for Review (`appStoreVersions`' `appStoreState` `WAITING_FOR_REVIEW`).
4. **Release it after approval.** The version is released **manually** (Manual release, no phased release), so approval leaves it in Pending Developer Release and Users don't get it until the maintainer presses Release This Version on the version's page in App Store Connect (`asc`: create an `appStoreVersionReleaseRequests` for the version). A phased release (7 days of automatic updates in steps) is the Phased Release for Automatic Updates switch on the version's page, set before submitting (`asc`: an `appStoreVersionPhasedReleases` for the version); it's off.
5. **Check nothing was left behind.** App Store Connect keeps one editable draft, and the next release's listing push renames that draft to its own number, so a tag that was built but never submitted leaves no trace there except its build (2.12.0, build 96, was built and never submitted, and nobody noticed until 2.12.1). After each release, compare the tags (`git tag --list 'v*' --sort=-v:refname`) with the App Store's version history and the TestFlight builds: every tag newer than the version on sale should be Waiting for Review, In Review or Pending Developer Release, and a build with no version submitted for it is a release that stopped at step 3 (`asc`: `appStoreVersions` of the app with their `appStoreState`, and `builds` of the app).

## Contributing and security

This project doesn't take outside contributions; see [`CONTRIBUTING.md`](CONTRIBUTING.md). Report vulnerabilities privately as described in [`SECURITY.md`](SECURITY.md).
