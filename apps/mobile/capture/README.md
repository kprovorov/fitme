# The capture build

The marketing screenshots' simulator build ([ADR 0031](../../../docs/adr/0031-marketing-screenshots-use-an-isolated-simulator-build.md), project "Automate localized iPhone marketing screenshots"). It is Fitme's own Release build, real screens, navigation, translations and media, with every service it talks to replaced by a local fixture server and a few capture-only modules, so a Scene opens the same way on every run and no capture ever reaches a real account.

## The smoke test

```bash
apps/mobile/capture/smoke.sh               # build the capture app, then run the smoke Scene twice
apps/mobile/capture/smoke.sh --skip-build  # run it again on the last build
pnpm --filter @fitme/mobile capture:check-bundle  # the capture modules are in the capture bundle and nowhere else
```

Needs a Mac with Xcode 27.2, the iOS 27.2 simulator runtime, CocoaPods and Maestro, and **no** private input: every User, row and picture of the smoke Scene is made up. Never run it through `scripts/with-dev-env.sh`: the build refuses to start while a Clerk, Sentry, PostHog or RevenueCat key is set. It writes only to `apps/mobile/node_modules/.cache/capture` (the app, the native build cache, `server.log`, `xcodebuild.log`, Maestro's output) and deletes the native project (`ios/`) it generated, even when the build fails, so the next `pnpm ios` prebuilds Fitme's own again. It refuses to start the build while `apps/mobile/ios` exists, rather than replace it.

The run builds the capture app, boots a simulator of its own (`Fitme Capture`, iPhone 18 Pro on iOS 27.2, made once), installs the app fresh, starts the fixture server and launches the smoke Scene twice through Maestro (`flows/`):

1. The made-up User is signed in on Fitme Pro, on Profile. The flow switches the units to US through the real screen (a write through the fixture server) and opens the Library tab (which caches its Exercises in MMKV).
2. The runner picks the Scene again, and the app relaunches without Maestro clearing its data: Profile is metric again, since the server reset its rows and the app emptied its own storage.

Then `server/check-smoke.ts` reads the server's ledger and fails on any request no fixture answered, any request the app refused to send off the machine, a launch that didn't read the minimum version (`GET /v1/client-config`) or the Profile, or a second launch that found nothing of the first one's to clear.

## How it fits together

- **The switch.** `FITME_CAPTURE=1` when the bundle is made, and only then (`metro/capture.mjs`): Metro swaps `@clerk/expo` (and its subpaths), `react-native-purchases`, `react-native-purchases-ui`, `posthog-react-native`, `expo-video` and the app's seam `~/lib/capture` for the modules in `app/`. `app.config.ts` gives the same build its own bundle identifier (`com.fitmeproject.ios.capture`), name and scheme, and no associated domains or Sign in with Apple. Every other build ships `lib/capture.tsx`, which renders its children and nothing else; nothing at run time (a launch argument, a link, a setting) can turn a production app into the capture build, since the capture modules aren't in its bundle. `check-bundle.mjs` exports both bundles and proves it from their source maps.
- **The runtime** (`app/runtime.tsx`, what `~/lib/capture` becomes). The root layout imports it first. As it loads it empties the app's storage (every MMKV key, the documents and caches directories: the saved Conversation, the Exercise caches, the Conversation's photos) and replaces `fetch` and `XMLHttpRequest` with ones that reach the fixture server only, refusing and reporting anything else. Its `CaptureGate` then reads the Scene's startup record and, before the app renders, starts the clock at the Scene's instant (`app/clock.ts`), signs the Scene's made-up User in and sets their Subscription, empties the image caches, and opens the Scene's route.
- **The adapters** reuse the screen tests' contracts: the fake Clerk User (`test-utils/fake-clerk.ts`) is the signed-in User, the fake RevenueCat customer (`test-utils/fake-revenuecat.ts`) the Subscription. The paywall, sign-in and analytics stand-ins throw, so a Scene that reaches one fails. `app/expo-video.ts` holds every clip at the Scene's frame (`media.videoSeconds`).
- **The fixture server** (`server/`, `pnpm --filter @fitme/mobile capture:server`, Node through `tsx`, on `127.0.0.1:48731` only). It answers `/v1` over the fake Public API's in-memory rows (`test-utils/fake-public-api.ts`), `GET /v1/client-config`, synthetic Library thumbnails and a Scene's own media, and the capture controls of `contract.ts`: the runner picks a Scene (`POST /capture/scene`, which resets every row first), the app reads its startup record (`GET /capture/startup`) and reports what it cleared, refused or couldn't do (`POST /capture/report`), the runner reads back the ledger (`GET /capture/ledger`). Every other request, and every `/v1` route the fake doesn't implement, is answered 404 or 501 and recorded as unexpected.
- **Scenes** are modules of their own under `server/scenes/`, registered in `server/scenes/index.ts`. Each `prepare`s its rows and media and answers its startup record (`contract.ts`'s `captureStartupSchema`: the User, the Subscription, the route, the clock and the media frames). A new Scene adds its module; a new control adds a field to the schema and its use in `app/`.

## What "only loopback" means

The app's own requests go through the guarded `fetch` and `XMLHttpRequest`, which refuse anything but the fixture server's origin. Clerk, RevenueCat and PostHog aren't in the bundle, and Sentry has no DSN. Every URL a Scene hands out (thumbnails, clips, the Profile photo, which every Scene sets so Clerk's default picture is never loaded) is on the fixture server, so native image and video loads stay on the machine too. The server serves thumbnails and a Scene's own media, but no clip yet: a Scene that plays an Exercise's video fails on it as an unexpected request until the server serves one. It isn't an OS-level block: a native SDK that opened its own connection wouldn't pass through the guard, which is why the SDKs are swapped out rather than configured off.
