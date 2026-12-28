# Data-practice evidence for the ChatGPT listing

Inspected on 2026-10-13; the mobile analytics section was rewritten from the code on `main` on 2026-11-28 (FIT-880), and the MCP connection's analytics on 2026-12-02 (FIT-986). The mobile events table was checked against the app's tracking plan again on 2026-12-25 (FIT-1378). This is an internal evidence note, not a published privacy policy or a declaration that production data processing has been fully audited. It proves code paths, not delivery: a call in the code shows what the app hands its analytics SDK, not what a vendor stored. It holds no real User data, tokens or secrets.

## MCP connection

Requests authenticate through Clerk; user tools read and write the caller's Fitme data. Tool results are returned to the connected client, including ChatGPT. For example, `get_profile` returns age, gender, height, weight, measurement system, units and training preferences (goal, place, experience level, workouts a week and workout duration). Plan and workout tools return the requested training records.

### Usage analytics

The MCP application sends usage analytics to PostHog through PostHog's MCP analytics SDK (`@posthog/mcp`, pinned to an exact version in `apps/mcp/package.json`, over PostHog's Node client `posthog-node`, a `^6` range there; ADR 0028, `docs/adr/0028-mcp-usage-analytics-carry-no-tool-content.md`). It has no Segment or Mixpanel integration in its source or dependencies, and it does not run the mobile application's analytics wrapper. Everything below is in `apps/mcp/src/analytics.ts` unless a file is named.

**What is sent.** Two events, and nothing else: `$mcp_tool_call`, one per tool call, and `$mcp_initialize`, one per `initialize` handshake (a client on MCP protocol `2026-07-28` makes none, so it sends only the first). The allowlist that decides this is `toAllowedEvent` over `ALLOWED_EVENTS` and `ALLOWED_PROPERTIES`, passed to the SDK as `beforeSend`, so it runs on every event just before `@posthog/mcp` hands it to the `posthog-node` client. An event not on the list is dropped whole; a property not on the list is removed, whatever a later `@posthog/mcp` release adds. The properties it keeps:

| Property | What it holds |
| --- | --- |
| `$mcp_source` | the SDK's marker that the event is MCP analytics |
| `$mcp_tool_name` | the tool's name |
| `$mcp_input_keys` | the names of the arguments sent, never their values |
| `$mcp_duration_ms` | how long the call took |
| `$mcp_is_error`, `$mcp_error_type` | whether the call failed, and the error's type, never its message |
| `$mcp_server_name`, `$mcp_server_version`, `$mcp_server_build` | the server's name and version, and the deployment's commit (`VERCEL_GIT_COMMIT_SHA`, when set) |
| `$mcp_client_name`, `$mcp_client_version`, `$mcp_client_user_agent`, `$mcp_vendor_client` | the Third-party app's name and version as it reports them at `initialize` (or, on protocol `2026-07-28`, in each request), the request's user agent, and the client name Anthropic's apps send in a header (`x-anthropic-client`), when there is one |
| `$mcp_protocol_version`, `$mcp_interface` | the negotiated MCP protocol version, and the constant `mcp` |
| `$session_id`, `$mcp_session_source` | an id grouping the calls of one conversation, and where it came from |
| `$lib`, `$lib_version`, `$geoip_disable` | the library's name and version, and the GeoIP opt-out (below) |

The allowlist doesn't see everything that goes out: after `beforeSend`, `posthog-node` adds properties of its own to each event (`_sdkEventProperties` in its `dist/client.mjs`): `$is_server`, `$geoip_disable`, `$lib` and `$lib_version` as installed today, and others only with options the app doesn't set (a service name, a release id, feature flags). A later `posthog-node` release could add more there without passing the allowlist.

The session id comes first from the conversation id ChatGPT or Claude sends in a tool call's `_meta`, hashed by the SDK into a stable `ses_…` id (so the same conversation always gets the same session id), else from a token the SDK puts in the `Mcp-Session-Id` header of the `initialize` answer, which the client replays. That token holds a session id, the Third-party app's name and version and the protocol version, nothing about the User; it is unsigned, and the server stores nothing and checks no session (see the comment at the top of the file). A client on protocol `2026-07-28` gets no such header: without a conversation id, each of its calls has a random session id of its own. The conversation id itself is not on the list, so it is never sent as such.

**Who an event is about.** The distinct id is the User id of the request's verified Clerk token: `requireClerkUser` in `apps/mcp/src/auth.ts` sets it, and `apps/mcp/src/create-app.ts` hands `clerkUser.userId` to `analytics.instrument` for each request's server. The SDK's `identify` hook answers that id alone, so the server sets no person properties and no groups; `$set`, `$set_once` and groups are not on the allowlist either.

**What is never sent, and the code that keeps it out.**

- Argument values (`$mcp_parameters`), tool results (`$mcp_response`), error messages and the tool's description: not on `ALLOWED_PROPERTIES`, so removed from every event.
- Argument values, tool results (and what an `input_required` round asks for) and the text of an error, before the allowlist: `captureParameters: false`, `captureResponses: false` and `captureErrorMessages: false`, so the SDK never builds `$mcp_parameters` or `$mcp_response`, and its error message names only the tool (`Tool log_set returned an error`).
- The agent's intent and its model: `context: false` and `captureModel: false`. With these off, the SDK adds no `context` or `llm_model` argument to any tool's schema, and neither property is on the allowlist.
- Conversation ids: `enableConversationId: false`, so no conversation id argument is added and no block is appended to tool results.
- Exceptions: `enableExceptionAutocapture: false`, and no exception event is on `ALLOWED_EVENTS`. Errors are reported to Sentry only (`reportError`).
- Tool listings, missing-capability reports and feedback: `sendToolsListEvent: false`, `reportMissing: false` and `collectFeedback: false`, so no extra event is sent and no extra tool is added.

Each of these options is set explicitly in `createAnalytics`, those off by default too, so a changed SDK default doesn't turn one on.

**A Third-party app sees the same tools and results.** `apps/mcp/src/__tests__/analytics.test.ts` ("leaves the tool list and every tool result exactly as they are without analytics") sends the same `initialize`, `tools/list` and tool calls (a logged set, a Note, `ping`) to the app with analytics and without, and fails unless the answers are identical. The same file drives the real `@posthog/mcp` SDK between the app and a recording PostHog client (`apps/mcp/src/__tests__/recording-posthog.ts`, which records at `capture`, so before `posthog-node` adds its own properties): it checks that a Note's text and a weight appear nowhere in an event, that a failed call carries no error message, that no event carries a person property or group, or an `$mcp_` property off the list, that `tools/list` sends nothing, and that a PostHog client that throws or whose flush rejects never fails a tool call, and that the answer doesn't wait for the flush. `toAllowedEvent` is also tested on its own with made-up events and properties. `apps/mcp/src/__tests__/analytics-options.test.ts` wraps the real SDK's `instrument` to check that every one of these options is set off, and that the event the SDK builds, before the allowlist, already carries no argument value, result or error text.

**What turns sending on.** `analyticsFromEnv` builds a PostHog client only when `POSTHOG_PROJECT_API_KEY` is set; without it no server is instrumented and nothing is sent (tested: "builds no PostHog client and captures nothing without POSTHOG_PROJECT_API_KEY"). The client's host is fixed in code to PostHog's US ingestion host (`POSTHOG_HOST`). That the key is set only in the `fitme-mcp` Production environment, so that local runs, previews, tests and CI send nothing, is environment configuration, not something the code proves.

**IP address and location.** Code: no property carrying the User's IP address or a location is on the allowlist, and `posthog-node` marks each event `$geoip_disable: true` by default (the app doesn't override it), asking PostHog not to derive a location. The events are sent from the server, so the address PostHog's ingestion sees on the request is the hosting platform's, not the User's device. PostHog project setting: that the project discards IPs before storage (see IP addresses under Mobile analytics) is a setting a person made in PostHog; nothing in the code proves it.

**Deletion.** The events' distinct id is the User id, the same id the mobile app identifies with and the one the `user.deleted` webhook deletes by (`posthogPersonDeleter` in `apps/webhooks/src/posthog.ts`, see Deletion under Mobile analytics). They are on the User's person, so that deletion covers them, with the same caveats: PostHog deletes in the background and keeps backups for a period.

**What the code doesn't prove.** That the key is set where described, what PostHog actually stored (which properties its ingestion added, whether it kept a location), whether the IP-discard and internal-users settings are on, and how long PostHog keeps the events. Which properties `posthog-node` itself added (above). A failed send is logged (`console.warn`) and never reported to Sentry, and the app adds no retry of its own beyond `posthog-node`'s, so a dropped event leaves no trace in the code's own records.

### Access logs

`apps/mcp/src/create-app.ts` enables Hono's default request logger. The installed Hono logger logs HTTP method, URL path **including any query string**, response status, and elapsed time. That normal access logger does not log request/response bodies or authorization headers. This does not establish what exceptions, dependencies, hosting infrastructure, platform integrations, or externally configured drains may log. There is no application-level log-retention setting in this source.

Live Vercel project inspection confirmed `fitme-mcp` serves `mcp.fitmeproject.com` in the `provorovdev` team. The project information returned by the connector did not expose log retention. The scoped log-drain list request returned HTTP 404; drain configuration is **unverified**, not known to be absent.

## Mobile analytics

### Vendor

Current builds send product analytics to PostHog, one project on US Cloud (ADR 0026, `docs/adr/0026-product-analytics-go-straight-to-posthog-in-the-us.md`), through PostHog's React Native SDK (`posthog-react-native`, pinned in `apps/mobile/package.json`).

- `apps/mobile/lib/analytics.ts` is the one way the app sends analytics and the only importer of the SDK. It builds one standalone client (`new PostHog(key, options)`), with no PostHog provider in the React tree.
- The key and host come from `EXPO_PUBLIC_POSTHOG_KEY` and `EXPO_PUBLIC_POSTHOG_HOST` (`clientOptions` and `posthogKey` in that file). That the host is PostHog's US ingestion host is a build environment value, not something the code fixes; the account-deletion call is the code that names the US host (`POSTHOG_HOST` in `apps/webhooks/src/posthog.ts`).
- Current builds send nothing to Segment or Mixpanel: no file in `apps/mobile` imports a Segment or Mixpanel package, and neither is in its `package.json`. See the transition section for older builds.

### Events

Every event the app can send is in the wrapper's event map, `AnalyticsEvents` in `apps/mobile/lib/analytics.ts`; a name or property outside it fails the typecheck. These are all of them, with every property the app supplies, and every place it's sent from:

| Event | Properties | Sent from |
| --- | --- | --- |
| Arnold Attachment Sent | `count` | `apps/mobile/app/(tabs)/arnold/index.tsx` |
| Arnold Message Sent | none (never the message's text or its photos) | `apps/mobile/app/(tabs)/arnold/index.tsx` (once Arnold has taken the message: typed, a starter prompt or the planner's) |
| Creator Code Accepted | `code` (the Creator's public code, in capitals as the API answered it) | `apps/mobile/hooks/promo-code.ts` |
| Creator Code Refused | `reason` (`already_has_code`, `rate_limited`, `unavailable` or `unknown_code`; never the text typed) | `apps/mobile/hooks/promo-code.ts` |
| Exercise Added | `exercise_slug`, `workout_id` | `apps/mobile/app/workouts/[workoutId]/exercise-picker.tsx` |
| Exercise Deleted | `exercise_id`, `workout_id` | `apps/mobile/components/views/workout-view.tsx` |
| Exercise Replaced | `exercise_slug`, `workout_id` | `apps/mobile/app/workouts/[workoutId]/exercise-picker.tsx` |
| Note Cleared | `target` (`exercise` or `set`) | `apps/mobile/hooks/mutations/exercise-notes.ts`, `apps/mobile/hooks/mutations/workout-set-notes.ts` |
| Note Saved | `target` (`exercise` or `set`) | `apps/mobile/hooks/mutations/exercise-notes.ts`, `apps/mobile/hooks/mutations/workout-set-notes.ts` |
| Paywall Opened | `source` (`profile`, `subscription`, `create_plan`, `arnold_send`, `arnold_refused_turn`, `onboarding`, `onboarding_creator_code` or `subscription_creator_code`) | `apps/mobile/lib/paywall.ts` (each time the app presents the paywall, from those screens) |
| Plan Activated | `plan_id` | `apps/mobile/hooks/queries/plans.ts` (activating a Plan, and saving a new one), `apps/mobile/hooks/arnold-plan-proposals.ts` (a new Plan accepted from Arnold) |
| Plan Deleted | `plan_id` | `apps/mobile/hooks/queries/plans.ts` |
| Plan Edited | `plan_id` | `apps/mobile/hooks/mutations/plans.ts`, `apps/mobile/hooks/arnold-plan-proposals.ts` (a change accepted from Arnold) |
| Plan Proposal Accepted | `kind` (`change` or `new_plan`), `routine_count`, `exercise_count`, `set_count` | `apps/mobile/components/chat/cards/plan-proposal-card.tsx` |
| Plan Proposal Declined | `kind` (`change` or `new_plan`), `routine_count`, `exercise_count`, `set_count` | `apps/mobile/components/chat/cards/plan-proposal-card.tsx` |
| Plan Proposal Suggested | `kind` (`change` or `new_plan`), `routine_count`, `exercise_count`, `set_count` | `apps/mobile/hooks/arnold-plan-proposals.ts` (a proposal arriving live, not one a reopened screen replays) |
| Plan Saved | `plan_id`, `source` (`builder` or `arnold`) | `apps/mobile/hooks/queries/plans.ts`, `apps/mobile/hooks/arnold-plan-proposals.ts` (a new Plan accepted from Arnold) |
| Plan Update Accepted | `plan_id`, `routine_id`, `workout_id` | `apps/mobile/components/workouts/plan-update-sheet.tsx` |
| Plan Update Declined | `plan_id`, `routine_id`, `workout_id` | `apps/mobile/components/workouts/plan-update-sheet.tsx` |
| Plan Update Suggested | `plan_id`, `routine_id`, `workout_id`, and a count per change kind: `replace_exercise`, `add_exercise`, `remove_exercise` | `apps/mobile/hooks/finish-workout.ts` |
| Profile Filled | `age`, `gender`, `weight_unit` (holds the measurement system), and from the new onboarding the training preferences given: `goal`, `place`, `experience_level`, `frequency`, `workout_duration` | `apps/mobile/app/onboarding/profile.tsx`, `apps/mobile/hooks/save-onboarding-answers.ts` (the new onboarding) |
| Set Removed | `exercise_id`, `logged`, `workout_id` | `apps/mobile/hooks/remove-workout-set.ts` |
| Set Tracked | `exercise_id` | `apps/mobile/components/views/workout-exercise-set-row-view.tsx` |
| User Deleted Account | none | `apps/mobile/hooks/mutations/auth.ts` (sent anonymously, after the reset) |
| User Logged In | none | `apps/mobile/components/views/login-view.tsx`, `apps/mobile/components/views/verify-code-view.tsx`, `apps/mobile/hooks/native-social-auth.ts` |
| User Logged Out | none | `apps/mobile/hooks/mutations/auth.ts` (sent before the sign-out) |
| User Registered | none | `apps/mobile/components/views/verify-code-view.tsx`, `apps/mobile/hooks/native-social-auth.ts` |
| Workout Completed | `plan_id`, `routine_id` (each left out once gone) | `apps/mobile/hooks/finish-workout.ts` (a first finish only, not a repeat) |
| Workout Discarded | `logged_set_count`, `source` (`finish_alert` or `menu`) | `apps/mobile/hooks/discard-workout.ts` |
| Workout Started | `plan_id`, `routine_id` (each left out once gone) | `apps/mobile/hooks/start-workout.ts` (a new Workout only, not a resume) |

`exercise_id` holds a Workout Exercise's id and `weight_unit` the measurement system; the names are kept as they were in the history (ADR 0026), with two exceptions. `routine_id` and `routine_count` replaced `workout_id` and `workout_count` when a Plan's day became a Routine (ADR 0029). `workout_id` then came back as the id of the Workout itself, replacing `workout_session_id` (the Plan Update events) and `session_id` (the Exercise and set events) (ADR 0036): events up to 2026-12-09 hold a Routine's id under it, so a query on it starts after that day. Builds up to v2.12.1 still send the two replaced properties.

The new onboarding is off in every released build (`isNewOnboardingOn` in `apps/mobile/lib/new-onboarding.ts`), so none of them sends `Profile Filled`'s training preferences or `Paywall Opened`'s `onboarding` source yet. A Plan Proposal's events carry counts only, never a name, an Exercise, a weight or any text of the Conversation. `Set Tracked` carries no reps and no weight, and no event in the map carries a set's reps, a weight or a note's text.

### What the SDK adds by itself

These come from PostHog's SDK, not from Fitme's code; the code only turns the first one on.

- App lifecycle events: Application Installed, Updated, Opened (also on a return from the background) and Backgrounded (`captureAppLifecycleEvents: true` in `clientOptions`, `apps/mobile/lib/analytics.ts`).
- Device and app details on each event, such as the device's manufacturer and model, the system version and the device's locale. `expo-device` is a dependency of the app (`apps/mobile/package.json`) so the SDK can read the model; no Fitme file reads it for analytics. That the SDK attaches these fields, and which ones exactly, is the SDK's behaviour, not proven by Fitme's code.
- A session id and an anonymous device id, generated and kept by the SDK. Its state (ids and the queue of unsent events) is kept in the app's MMKV storage (`customStorage` in `clientOptions`).

### What the app records by hand

- Screens: one `screen` call each time the focused route changes, named by its route template (`/(tabs)/history`, `/plans/[planId]`), never the concrete path, and with no params or properties (`screenNameOf` and `useScreenEvents` in `apps/mobile/hooks/screen-events.ts`, called from the root layout).

### Identity

`apps/mobile/components/auth-sync.tsx` is the wrapper's only caller of `identify` and `reset`.

- The person's distinct id is the Clerk User id. `identify` carries the User's email and name from Clerk and, once the Profile has been read, its measurement system (`AnalyticsTraits` in `apps/mobile/lib/analytics.ts`). A change to any of the three identifies again.
- Every sign-out resets the identity, however the session ended (log-out, a deleted account, an expired session, a session that ended while the app was closed): `auth-sync.tsx` calls `analytics.reset()` whenever Clerk has loaded with nobody signed in, and the wrapper remembers who it identified (`analytics.identifiedUser` in MMKV) so it resets once per sign-out.
- Events sent before sign-in carry the SDK's anonymous id. PostHog links them to the User at `identify` (its documented identify behaviour; not proven by Fitme's code).
- `User Logged Out` is sent before the sign-out, so it carries the User's id; `User Deleted Account` is held until after the reset (`sendAfterReset`), so it is anonymous and not linked to the deleted person.
- Sentry is given the User id only, never the email or name (`Sentry.setUser({ id })` in `auth-sync.tsx`).

### What is not collected

- Touches and typed text: there is no PostHog provider in the tree, so the SDK's touch autocapture never runs, and the app sends no text a User typed: no event property is free text. `Creator Code Accepted` carries a Creator's public code as the API answered it, and a code that was refused is never sent.
- Session replay: `enableSessionReplay: false`, and the replay plugin isn't a dependency.
- Errors: `errorTracking: { autocapture: false }`; Sentry reports the app's errors.
- Feature flags are not preloaded (`preloadFeatureFlags: false`).
- App language: no event or trait carries it. The device's own locale may still arrive as an SDK-added field (above).
- Reps, weights and note text: absent from every event in the map, `Set Tracked` included.

### Where sending is off

`shouldSendAnalytics` in `apps/mobile/lib/analytics-decision.ts` sends only with a key, outside a development build (`__DEV__`) and outside an E2E build (`IS_E2E`, `EXPO_PUBLIC_E2E_ENABLED` in `apps/mobile/lib/constants.ts`); without them the wrapper builds no client and every call does nothing. The `e2e-simulator` profile in `apps/mobile/eas.json` sets `EXPO_PUBLIC_E2E_ENABLED`. Preview builds send nothing because the PostHog key is set only in the EAS `production` environment and the `preview` profile builds with the `preview` environment: that is an environment configuration, not something the code proves.

### Deletion

On Clerk's `user.deleted` webhook, `apps/webhooks/src/routes/clerk.ts` deletes the User's data, resets their Arnold Conversations, then deletes their person and events in PostHog by the User id (`posthogPersonDeleter` in `apps/webhooks/src/posthog.ts`: `POST /api/projects/{id}/persons/bulk_delete/` with `delete_events: true`). A failure answers 500, so Clerk retries.

What that doesn't cover, per PostHog's own data-deletion docs (vendor behaviour, not proven by code):

- Anonymous events never linked to a person: events from before a sign-in that was never followed by `identify`, events after a reset, and `User Deleted Account` itself.
- PostHog deletes in the background and keeps backups for a period after; the webhook's 202 means queued, not erased.

### IP addresses

The PostHog project is set to discard client IPs before storage. That is a project setting a person made in PostHog; nothing in the code proves it, and the SDK still sends the IP with each request. GeoIP country and city may still be derived before the IP is dropped.

### Transition (temporary)

This section describes a temporary state and should be removed once Segment and Mixpanel are erased.

- Builds released before the PostHog cut-over still send to Segment, which forwards to Mixpanel, until the minimum version gate (`GET /v1/client-config`, `apps/api/src/routes/client-config.ts`) cuts them off.
- Mixpanel's history is being imported into PostHog. Those imported events include the reps and weights `Set Tracked` carried before the cut-over.
- Segment's and Mixpanel's data is to be erased once the import is checked.

### Historical: Segment and Mixpanel setup (as inspected on 2026-10-13)

Kept as the record of what older builds sent and where. None of it describes current builds.

Older builds used `@segment/analytics-react-native`, configured through `EXPO_PUBLIC_SEGMENT_WRITE_KEY`. At the time they identified the Clerk user ID, email and name, and `Set Tracked` carried completed reps and weight alongside the Exercise ID.

The user confirmed using Mixpanel. The Mixpanel project Segment fed has **EU** data residency. Its Overview and organization Data & Privacy pages did not show a retention duration. Data & Privacy offers user-data export/deletion requests. No settings, exports, or deletion requests were changed or submitted.

The Segment workspace showed two React Native sources, **Mobile App** and **Local**, and a Mixpanel destination receiving from **Mobile App**. That destination was **Enabled**, used the **EU** region, and its project token matched the inspected Mixpanel project. The token and destination secret are intentionally not copied into these notes.

The enabled mappings included Identify (All), Page (All), Screen (All), Group (All), and Track calls. The Track mapping matched Track events whose name is not `Order Completed`; a separate enabled mapping handled that event name. This preconfigured purchase mapping does not establish that Fitme emitted purchase events.

The Track mapping mapped the entire incoming `properties` object to Mixpanel Event Properties. It also mapped user/anonymous identifiers, message ID, timestamp, and app/device/network/locale/IP context when present. A configured mapping does not prove that every optional context field (for example an advertising ID) was populated by the app.

No mapping was saved and no test event was sent. Destination filters/functions, detailed Identify field mappings, retention, and deletion propagation remained unverified. No real user event payloads were loaded during this check. `reset()` in those builds reset the SDK identity; it was not evidence that previously sent analytics data was erased from Segment or Mixpanel.

## Website and other services

The marketing site sends to PostHog's US hosts through its `/ingest` rewrites (`apps/site/next.config.ts`, `apps/site/instrumentation-client.ts`, with PostHog's exception capture off); that its key is the mobile app's project is an environment value, not code. It also uses Vercel Analytics. Mobile authentication sync also identifies the user to Sentry (id only) and RevenueCat. None of these is the MCP application's usage analytics (MCP connection, above): they are sent by other parts of the service and cover more than the ChatGPT connection. Their coverage belongs in the service-wide privacy review; do not describe the entire Fitme service as collecting only anonymous events.

## Next verification

1. Confirm in PostHog that the project discards client IPs, and check its retention and the internal-users filter. Once the MCP key is set, check the first `$mcp_tool_call` and `$mcp_initialize` events carry only the allowlisted properties and `posthog-node`'s own (`$is_server`), and no IP address or location. Do not substitute a vendor default for an observed project setting.
2. Until Segment and Mixpanel are erased: verify the retention/deletion configuration or applicable account terms for both, then confirm the erasure once it's done.
3. Inspect Vercel retention and drain settings through the project dashboard or a working API. Check relevant hosting/auth/database service log practices.
4. Use those results to update the service privacy page and ChatGPT-specific disclosure. Do not promise automatic analytics deletion beyond what the deletion section supports, a fixed retention duration, or absence of external logging without supporting evidence.

Reference for retention disclosures: GDPR Article 13(2)(a) provides for a storage period or, where that is not possible, criteria for determining it: https://eur-lex.europa.eu/eli/reg/2016/679/ojv . This does not establish Fitme's actual retention settings or make its existing generic wording sufficient.
