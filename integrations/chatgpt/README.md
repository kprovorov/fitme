# Fitme ChatGPT marketplace listing

Status: **published**. The listing is live; its URL is in `apps/site/lib/plugins.ts`. The dated notes here and in [demo status](demo-status.md) are the record of preparing the submission in October 2026, kept as history. The repo doesn't record the later portal steps.

The public upload source is `fitme/`. It contains only the portable manifests and the existing Fitme icon. It deliberately contains no account bindings, secrets, reviewer credentials, or application source. The package has its own version, independent of the MCP server's: `0.1.0` was the initial package, and `0.2.0` names the workout tools by their new names.

## Confirmed listing decisions

- Publisher: Kyrylo Provorov (user-selected).
- Name: Fitme. Subtitle: Plan and track your workouts.
- The ChatGPT plugin has no paid features or purchases.
- Availability: every available country except Russia. The manifest currently lists 248 ISO country/territory codes excluding `RU`; reconcile this list with the portal's supported country choices before uploading a new version. Do not replace it with an empty list, which would remove the restriction.
- Reuse the existing 1024 × 1024 PNG icon for light and dark backgrounds.

## Verified on 2026-10-13 (history)

- Production `/health` returned 200 with `{"ok":true}`.
- OAuth resource discovery returned 200 and identified `https://clerk.fitmeproject.com` as the authorization server.
- An unauthenticated request to `/` returned 401 with the OAuth resource metadata challenge. Authenticated production tool calls were not part of this check.
- Website, support, privacy policy, and terms were public and identified Fitme. Their plugin-specific content was still incomplete on that date.
- All 72 MCP unit tests passed, MCP TypeScript checking passed, and changed source/manifests passed Ultracite. Unit tests do not replace host review cases.
- The submission's own change added `destructiveHint: false` to read-only tools and marked `log_set` as destructive because re-logging replaces stored values. It checked that all 20 tools registered then exposed the three review annotations. It was not yet deployed on that date.

## Preparation notes (history)

- The website's privacy policy and terms were extended to cover the ChatGPT connection. The code paths behind the disclosures are in [data-practice evidence](data-practices.md).
- A dedicated demo account was connected and populated with synthetic data.
- The walkthrough is hosted as an [unlisted YouTube video](https://www.youtube.com/watch?v=IJZfwLEahac). Signed-out playback was verified on 2026-10-14 and the URL is in `review.demo_recording_url`. See the demo-status notes for recording limitations.

## Review cases and demo

See [demo status](demo-status.md) for the connection and rehearsal evidence. The demo fixture uses Barbell Squat with synthetic 20 kg values. The live Library was checked on 2026-12-25: it no longer lists the Barbell Back Squat the October rehearsals used, and a search for that name finds Barbell Squat (`barbell-squat`).

All five positive and three negative cases live in `fitme/plugin.json` under `extensions.com.openai.review.test_cases`. **All eight prompts were rehearsed in ChatGPT on 2026-10-14**, before the workout tools were renamed and the cases updated to match: the five supported flows returned their expected visible outcomes, and the three unsupported requests returned explicit refusals. The initial missing-profile blocker was resolved through mobile onboarding. See the status document for ids, evidence, and limits of these UI checks. The positive cases create, rename, log and finish a small demo workout, then inspect its history; run them in order on the dedicated account. Keep the account's profile set to metric and make sure it has the standard exercise catalog. Use a fresh account or clean up earlier demo plans to avoid duplicate-name ambiguity. Keep the account's credentials only in the portal's secure reviewer-access fields, never in this repo or the ZIP, and do not record a real user's private training data.

Suggested recording, if a new version needs one (about 3–4 minutes):

1. Show the Fitme development connection in ChatGPT, already signed in to the dedicated demo account. Keep all authentication secrets off screen.
2. Ask: “Find squat exercises in Fitme and show me how to do one.” Show real returned exercise details.
3. Run the create-plan prompt from the manifest. Show the resulting plan and acknowledge that it becomes active.
4. Run the rename and workout-tracking prompts. Show the actual recorded first set and the finished workout; do not imply the second set was performed.
5. Ask for the latest finished workout and its exercise history. Show the returned reps, weight and units.
6. Ask to import Apple Watch sleep data and show the unsupported-capability explanation without a Fitme tool call.

Computer control can help perform the walkthrough if desired. It does not by itself record video: use an available recorder or start the Mac screen recorder before the walkthrough. Play the saved recording back, check legibility and absence of secrets, then host it at a chosen reviewer-accessible destination.

## Publishing a new version

Upload the ZIP as a draft using the listing's publisher, connect the production MCP server through OAuth, and run the review cases on that exact saved version. The portable public schemas do not validate OpenAI extension semantics, so check the imported metadata in the portal, along with the category, publisher identity and domain, countries, reviewer access, required scans, and current attestations. The authorized developer must complete legal/policy attestations. Submission for review and publication after approval are separate actions; creating a private plugin does neither.

### When a version renames tools

ChatGPT hides a tool name it hasn't seen until OpenAI has approved it, so renaming a tool in one step would take it away from everyone connected. The order is:

1. The MCP server serves both sets: the new names beside the earlier ones, which stay exactly as ChatGPT reviewed them. [The MCP server's README](../../apps/mcp/README.md) lists the pairs.
2. This package names only the new tools. Raise its version, say what changed in the release notes, and upload it as above. The portal's scan should list both sets.
3. While the version is in review, ChatGPT keeps using the earlier names and the new ones stay hidden. Nothing breaks if it's rejected.
4. Only once the version is approved and published, and the new tools work in ChatGPT, are the earlier ones deleted from the server.

Version `0.2.0` is such a version: seven workout tools have new names. FIT-1381 tracks its approval, and FIT-1384 deletes the earlier tools after it.

## Rebuild the archive

From the repository root:

```sh
python3 - <<'PY'
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
root = Path('integrations/chatgpt')
with ZipFile('/tmp/fitme-plugin.zip', 'w', ZIP_DEFLATED) as archive:
    for path in sorted((root / 'fitme').rglob('*')):
        if path.is_file():
            assert not path.is_symlink(), path
            archive.write(path, path.relative_to(root))
PY
unzip -l /tmp/fitme-plugin.zip
```

Inspect the ZIP's contents before uploading it.
