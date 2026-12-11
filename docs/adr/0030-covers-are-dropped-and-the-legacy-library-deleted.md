---
status: accepted
date: 2026-12-10
---

# Covers are dropped and the Legacy Library is deleted

No screen has shown a Cover since 2.11.0, and the minimum version gate (2.11.0) cuts off every build that did. Even so, every Plan write in the Public API, MCP and Arnold still loads the Legacy Library's index just to pick one, and refuses the write when that index can't load. So Covers go entirely. No Routine gets one, `cover` leaves `/v1`, the MCP outputs and the `routines` table, and `pickCovers` and the index go with them. With nothing left reading it, the Legacy Library goes too: the Library API (`apps/library` and everything that hosts it), `@fitme/library-sdk`, the `library.json` blob, the `exercise-media` bucket and the `fitme-exercises` repo. This supersedes ADR 0014 and closes ADR 0022's open item ("once Covers have moved or gone").

## Considered options

- **Drop Covers (chosen).** It takes the Legacy Library out of the Plan write path and deletes a second bundle, loader, fixture, service and repo kept alive for an id no screen shows.
- **Move Covers into the new Library (`fitme-library`).** Real work across two repos for a feature nothing displays, and the stock photos' licence forbids serving them from the public `library` bucket.
- **Keep `library.json` for Covers alone.** Plan writes would stay hard-coupled to a bundle nobody reads.

## Consequences

- **Removing `cover` from `/v1` is a deliberate removal through the oasdiff allowlist**, made safe by the gate, as FIT-1027 removed the old Workout names. It doesn't need `/v2`.
- **A Plan's version marker changes once** when `cover` leaves it, so a Plan Proposal waiting at that deploy is refused once as `plan_changed`.
- **The Cover images are deleted, not archived.** The licensed Unsplash+ files were reachable from the public `exercise-media` bucket. Bringing Covers back would start from new images on the new Library.
- **`@fitme/library-bundle` keeps only the new Library**, under its root exports.
- **Support for `replaced_slugs` goes too**, since production's bundle already dropped its map. A future Library replacement that needs an old → new map (ADR 0022's path) builds it again.
- **`requested_slug` stays in `/v1/exercises?slugs=`**, always equal to `slug`, because 2.11.x matches lookup answers by it. The app stops reading it, and the field can leave `/v1` after a later gate raise.
