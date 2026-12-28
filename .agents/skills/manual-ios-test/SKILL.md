---
name: manual-ios-test
description: Manually test the Fitme iOS app on an Expo (EAS) cloud simulator - work through a checklist, a ticket's acceptance criteria or a changed screen by hand, with a verdict and evidence per item. Use when asked to manually test, QA, smoke-test or try out the mobile app or a mobile change on the Expo simulator.
---

# Manual iOS test on the Expo simulator

Run a **checklist** against the real app on an EAS cloud simulator and hand back a verdict, with evidence, for every item. This is a testing pass: report what's broken, and fix it only when the user asked for that too.

`docs/agents/ui.md` ("See it before you ship it") is the source of truth for the simulator loop, its gotchas and the local simulator. Read that section first. On a Mac, when the user named neither Expo nor the cloud, use the local simulator, which costs nothing and shows in T3's Device panel: follow it there, teardown included, and use this skill for the checklist, the verdicts and the report (steps 1, 4, 5 and the table in 6), with the `agent-device` command `device_open` answers in place of `ad`.

Below, `ad` stands for `.agents/skills/manual-ios-test/scripts/ad.sh`: agent-device on this worktree's cloud session, at the versions `scripts/sim-loop.sh` pins. Shell state doesn't carry over between calls, so write the path out each time.

## 1. Write the checklist

Take the items from what the user gave you, else the Linear issue's acceptance criteria, else `apps/mobile/e2e/manual/*.md` when one covers the feature, else the branch's diff against `origin/main`. Write each item as an action and the exact thing that should be on screen afterwards. Read the changed Screen and its catalog strings for real `testID`s and text.

For a changed Screen, add its loading, empty and error states, and the largest text size.

Mark what this simulator can't show as **blocked** now, naming what it needs instead:

| Item | Why it's blocked here |
| --- | --- |
| Offline, airplane mode | `settings airplane` and `settings wifi` change only the status bar; the app stays online and saves still land |
| Buying, restoring, prices | A cloud simulator can't reach the App Store |
| Haptics, how motion feels | Needs a release build on a real iPhone |
| Arnold past the paywall | The test User is free; it needs a Fitme Pro entitlement in RevenueCat, which is the user's call |
| Taking a photo | The simulator has no camera |

Done when every item has an expected result you could be wrong about.

## 2. Bring the simulator up

```sh
scripts/sim-loop.sh up --cloud > <scratchpad>/sim-loop.log 2>&1
```

Run it in the background; a first run takes several minutes. It ends signed in on the Workout tab, as a test User with a metric Profile, an active two-Routine Plan and one finished Workout. A rerun reuses what's up.

- **It asks for `--build`** (no dev client matches the native fingerprint): stop and ask the user. A build takes about 20 minutes and comes out of the monthly EAS quota the releases use. `--dev-client <id>` is for a change that only looks native.
- **It fails:** its message names the log to read, in `node_modules/.cache/sim-loop/`.

The session bills from here until step 6, so have the checklist ready before you start it. Send the user the preview link so they can watch, printing only that field, since the answer also holds the session's token:

```sh
.agents/skills/manual-ios-test/scripts/ad.sh eas simulator:get --json 2>/dev/null | jq -r .remoteConfig.webPreviewUrl
```

## 3. Set up each item's starting state

- **A fresh start:** `ad relaunch`. A plain `open --relaunch` brings the Expo dev menu up over the app.
- **A screen with a route:** `ad open fitme://<path>` (`fitme://history`), the paths being the files under `apps/mobile/app/` without their `(groups)`.
- **The largest text size:** `ad settings text-size accessibility-extra-extra-extra-large`, then `ad relaunch`. Put it back with `large`.
- **More data:** through the app, or for a lot of it a throwaway script in your scratchpad, signing in and writing through the Public API as `seed` in `scripts/sim-loop.mjs` does. The database is this worktree's local one, so anything the test User owns is yours to change.
- **Arnold's screen:** nothing starts his server, so run `scripts/with-dev-env.sh Arnold -- pnpm dev:arnold` in the background.
- **A new User's screens** (sign-up, onboarding): log out in Profile, then register a fresh `+clerk_test` address. Its emailed code is always `424242`. `down` deletes only the loop's own User, so delete this one in the app (Account & Security) when you're done.

## 4. Work through the items

`ad help manual-qa` is the driving reference: read it once before the first item. One item at a time:

1. Act by label, `ad press 'role=button label="Finish"' --settle`, or by `testID`, `'id="home-screen"'`. `ad snapshot -i` lists an element by its label when it has one, though its `testID` from the code can still match; an id that doesn't match usually isn't on this screen. For a label that's there twice (`Log set 1` on every Exercise), take the ref from that snapshot.
2. **Verify the expected result by name**, with the settled diff, `ad wait text "…" 5000`, `ad wait absent '…'` or `ad is visible '…'`. `--settle` can stop on a loading spinner, so after anything that calls the API, wait for the result itself.
3. Screenshot it to an absolute path in your scratchpad, `ad screenshot <path>`, and read the image for what the tree can't tell you: clipping, overlap, wrong color, a toast over a button.
4. Write the verdict down before moving on: **pass**, **fail** or **blocked**.

On a surprise, repeat the item once from a known state. If it happens again it's a **fail**: note the steps, what you saw and what you expected, and look in `metro.log` and `api.log` for the error behind it. If it doesn't, report it as flaky with both results. Keep going to the last item either way.

## 5. Check the evidence

Go back over the list: every pass has a named check that ran on this build, every fail has steps someone else could follow, and every blocked item says what would unblock it. Rerun whatever falls short.

## 6. Tear down and report

```sh
scripts/sim-loop.sh down --delete
```

Run this on every way out, a failed or abandoned pass included: it ends the billing and deletes the test User. Stop Arnold too if you started it. Leave the session up only when the user asks to keep it, and say that it bills until `down` or 30 idle minutes.

Report in this shape, fails first, with the screenshots of the fails and of anything the user should look at:

| #   | Item | Verdict | Evidence |
| --- | ---- | ------- | -------- |

Say which commit you tested and whether the tree had uncommitted changes. Screenshots stay out of the repository.
