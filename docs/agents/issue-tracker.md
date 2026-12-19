# Issue tracker: Linear

Issues and specs (as projects) for this repo live in Linear, team **Fitme** (key `FIT`, so issues are `FIT-<n>`). Use the Linear MCP tools (`mcp__claude_ai_Linear__*`) for all operations. Pass markdown with real newlines, not `\n` escapes.

## Ids and field names

- **Writes take UUIDs, not `FIT-<n>` or names.** Every `{ id }` below is the UUID of the thing it names (an issue, a project, a user, a state). `RetrieveEntities` accepts an issue's identifier (`FIT-55`) and answers its `id`. The exceptions: a label can go by `{ name }`, the team by `{ key: "FIT" }` where this file shows it, and most states by `{ type }` (below).
- **The team's id and its states' ids**: `RetrieveEntities` with `entities: [{ type: "Team", id: "FIT" }]` and `selectByType: { Team: { issueStates: true } }`.
- **Your own user id**: `GetCurrentUser`.
- **A state** is `{ type }` or `{ id }`. `{ type: "backlog" }`, `"triage"`, `"completed"` (`Done`), `"canceled"` and `"duplicate"` each name one state here, but `started` covers both `In Progress` and `In Review`, so pass those two by `{ id }`.
- **Never guess a field name**: call `DescribeEntityTypes` with `types: ["Issue"]` (or `Project`, `Team`, `Comment`, …) before selecting or filtering on a field this file doesn't name. One unknown field fails the whole read. An issue has `status`, not `state`, and `gitBranchName`, not `branchName`.
- **A project's description is its `content`.** Its `description` field is only the one-line summary, so where this repo says "project description" (the spec), read and write `content`.

## Conventions

- **Create an issue**: `CreateIssue` with `team: { key: "FIT" }`, `title`, `description` and `labels: [{ name: "<label>" }, …]`: one type label (`feature`, `bug`, `improvement`, or `idea` for a raw idea that still needs specifying) and an area label for every app or area the issue is expected to change (see **Area labels**). Always pass `state: { type: "backlog" }`, never `Todo` (`unstarted`) or `Triage` (`triage`): moving an issue to `Todo` is the maintainer's call. When the skill knows its triage role (e.g. `/to-tickets` writing agent-ready tickets), add that role's label too (see `triage-labels.md`), still in `Backlog`.
- **Link it to the T3 thread**: an agent running in T3 Code calls T3's `link_issue` for every issue it files or takes on, right after creating it (or on picking it up), so the issue shows on the thread. This holds when it files through the Linear MCP (`CreateIssue`) as much as through T3's own `create_issue`, and for every ticket of a batch. If `link_issue` isn't listed in the session, skip it and say so in the reply.
- **Read an issue**: `RetrieveEntities` with the identifier. This call works as written, conversation and relations included:

  ```json
  {
    "entities": [{ "type": "Issue", "id": "FIT-55" }],
    "selectByType": {
      "Issue": {
        "identifier": true,
        "title": true,
        "url": true,
        "description": true,
        "status": true,
        "statusType": true,
        "priority": true,
        "assignee": true,
        "labels": true,
        "project": true,
        "parentIssue": true,
        "gitBranchName": true,
        "comments": true,
        "relations": {
          "select": {
            "relationType": true,
            "direction": true,
            "issue": {
              "select": {
                "identifier": true,
                "title": true,
                "status": true,
                "statusType": true
              }
            }
          }
        }
      }
    }
  }
  ```

- **List issues**: `ListIssues` with `view: { type: "Team", teamId: "<team id>", facet: "all" }` and a `filter` such as `{ labels: { $any: ["ready-for-agent"] }, status: { $is: "Backlog" } }` (`ReadSkillGuide` with `skill: "entity-filtering"` has the operators). It answers 25 issues by default and 50 at most: raise `skip` until you have `totalCount`. To find an issue by words, `SearchEntities` with `entityType: "Issue"` and `queries`. No filter takes a given parent: read its sub-issues with `RetrieveEntities` and the `subIssues` field.
- **Make an issue a sub-issue of a parent**: `parent: { id }` on `CreateIssue` or `UpdateIssue`. Use it to split one issue into smaller pieces; a feature with a spec is a project, not a parent issue (see **Specs live in projects** below).
- **Update an issue**: `UpdateIssue` with `issue: { id }` and only the fields that change.
- **Relate issues**: `{ isBlockedBy: "<issue id>" }`, `{ isBlocking: … }`, `{ isRelatedTo: … }` or `{ isDuplicateOf: … }`, in a list called `relationships` on `CreateIssue` and `issueRelations` on `UpdateIssue`. `{ unrelatedTo: … }` removes every relation with that issue.
- **Comment on an issue**: `PostComment` with `target: { type: "Issue", id }` and `body`.
- **Apply / remove labels**: `UpdateIssue` with `labels: [{ type: "add", labels: [{ name: "mobile" }] }, { type: "remove", labels: [{ name: "web" }] }]`. These are changes to the current set: a label you don't name stays, so never resend the whole set. (Only `CreateIssue` takes a plain list.)
- **Attach a file**: `PrepareFileUpload` with `filename`, `contentType` and `size` (the exact byte count), then `PUT` the raw bytes to `uploadRequest.url` with every returned header verbatim, within `expiresInSeconds`. Then put the returned `markdown` in a description or comment, or pass `assetUrl` to `CreateAttachmentFromUpload` with `issue: { id }` to list it under the issue's Resources.
- **Close**: comment first, then `UpdateIssue` with `state: { type: "completed" }` (or `"canceled"` for wontfix, `"duplicate"` with an `isDuplicateOf` relation for duplicates).

## Area labels

Every issue carries one label per area it's expected to change, alongside its type and triage labels: `mobile` (`apps/mobile`), `web` (`apps/web`), `site` (`apps/site`), `mcp` (`apps/mcp`), `api` (`apps/api`), `arnold` (`apps/arnold`; FIT-289 renames the Linear label to it, so until then the label still has its pre-rename name), `webhooks` (`apps/webhooks`), `jobs` (`apps/jobs`, ADR 0024), `database` (schema, migrations, RLS, RPCs and pgTAP in `packages/supabase`, plus `packages/db`), `ci` (`.github/` workflows, release and build pipelines, and repo-wide tooling: root `turbo.json` / `package.json`, Biome, `packages/typescript-config`) and `docs` (`AGENTS.md`, `docs/`, ADRs, `GLOSSARY.md`). One label points outside this repo: `fitme-library` means the work happens in the private `fitme-library` repository (the Library's content, media, bundle and publishing, ADR 0022). Never put it on an issue that changes this repo: agents pick their repo by it. Add all that apply (an Arnold feature with a new mobile screen is `arnold` + `mobile`). Other shared packages (`packages/core`, `packages/services`) have no label of their own: label the apps whose behaviour the change affects (e.g. a `packages/services` change used by MCP and Arnold is `mcp` + `arnold`). A feature that needs a migration gets `database` next to its app labels. Docs updated as part of a code change (e.g. the `AGENTS.md` entry for a new route) don't earn `docs`; it's for issues whose point is the docs. When an issue's scope changes, update its area labels too (see **Apply / remove labels**).

Workflow states: `Triage` → `Backlog` → `Todo` → `In Progress` → `In Review` → `Done` (plus `Canceled`, `Duplicate`). `Triage` is Linear's triage inbox and stands for the `needs-triage` role; see `triage-labels.md`.

## Gates and held issues

- **Gates are `blockedBy` relations, not just prose.** When an issue must wait on another issue, a release or a deployment ("Only start when…"), give it a Linear `blockedBy` relation as well as the prose (`UpdateIssue` with `issueRelations: [{ isBlockedBy: "<blocker id>" }]`): on that issue for another issue; for a release or a deployment, on a small `ready-for-human` gate issue ("v2.2.0 live in the App Store" for the release carrying FIT-n, assigned to the maintainer, closed by them when it holds). A gate that waits a further release ("one more release after the one with FIT-n") is a second gate issue, itself blocked by the first.
- **Check the blockers before starting.** Read the issue as in **Read an issue**: each entry of `relations` whose `relationType` is `blockedBy` is a blocker, with its own `statusType`. Any blocker whose `statusType` isn't `completed`, `canceled` or `duplicate` is open, and an open blocker means don't start. Read the prose gates too, and treat one with no relation yet as open until it's checked.
- **Holding an issue: `Backlog`, never `Todo`.** An agent that finds an issue isn't ready leaves it in `Backlog`, or moves it back there, adds the missing `blockedBy` relation, and comments what it's waiting for. It never sets `Todo`: that's the maintainer's call (see **Conventions**).

Branches and PRs reference the issue identifier (e.g. a PR titled `feat(mobile): … (FIT-60)`), which links them in Linear.

## Platform label

Agents run on Linux unless an issue says otherwise. An issue that needs macOS itself to be done or verified (Xcode, a local iOS build (`expo run:ios`, `eas build --local`), or the marketing screenshots' capture build, `apps/mobile/capture/smoke.sh`) also gets `mac`; agents on Linux skip it. Work that only needs the iOS simulator (the `docs/agents/ui.md` screenshot loop on a mobile screen, clicking through a flow) doesn't: agents on Linux run it on an EAS cloud simulator (`scripts/sim-loop.sh up --cloud`). Web, site and Figma-only work doesn't need it either.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external GitHub PRs on `kprovorov/fitme` as feature requests; `/triage` reads this flag.)_

## Specs live in projects

A spec (e.g. from `/to-spec`) is a Linear **project**, not an issue: `CreateProject` with `name`, `teams: [{ id }]`, `lead: { id }` (your own user id), `status: { id }` of `Planned` (`SuggestProjectProperties` with `field: "status"` lists the ids), a one-line summary as `description` (255 characters at most) and the whole spec as `content`. The implementation issues (e.g. from `/to-tickets`, including `ready-for-human` ones for manual setup) are created in that project with `CreateIssue` and `project: { id }`. Find a project with `SearchEntities` and `entityType: "Project"`; read a spec with `RetrieveEntities`, type `Project`, selecting `content`; list its issues with `ListIssues` and `view: { type: "Project", projectId }`. Prior art: "Migrate authentication to Clerk", "MCP OAuth through Clerk".

Projects carry no labels: never pass `labels` to `CreateProject` or `UpdateProject`, and ignore a skill's instruction to label the spec (e.g. `/to-spec`'s `ready-for-agent`). Triage labels go on the project's issues only.

## Splitting a spec into tickets

Every spec is broken into tickets the same way (`/to-tickets` and any hand-made breakdown alike):

- **One app or package per ticket.** Each ticket changes a single app (`apps/mobile`, `apps/arnold`, …) or a single package (`packages/i18n`, `packages/core`, …), and says which one in its description ("This changes only `apps/mobile`"). Work that spans several becomes one ticket per app or package, joined by `blockedBy` relations. For example:
  - catalog strings land in `packages/i18n` before the screen that shows them;
  - an API route lands before the app that calls it;
  - removing what's no longer used comes after the last ticket that used it (expand, then contract).

  Root docs (`GLOSSARY.md`, ADRs, `AGENTS.md`) written during the spec's design session are committed with it, not ticketed.

- **Tickets that edit the same file run one after another.** Before creating the tickets, list the files each one is expected to change: its source files and tests, and the docs it updates (a README, a section of `AGENTS.md`). Two tickets that share a file are chained with `blockedBy`, even when neither needs the other's code, so the second starts from a `main` that already has the first and its PR merges without rebasing onto a sibling's. The one exception is an append-only list in `AGENTS.md` (one item per line, in a stated order: see **Git** there), where parallel additions merge on their own; a paragraph or a bullet two tickets both rewrite is not one. Siblings that each add a check to one script, or each extend one section of a doc, are a chain, never a fan-out from a shared blocker.
- **Each shared interface belongs to one ticket.** A CLI flag, an export, a function signature, a route, a response field or a schema is built in the scope of exactly one ticket. Every other ticket that needs it says it uses it ("uses `--base` from FIT-<n>"), is blocked by that ticket, and never builds its own copy. A consumer that reads a field is blocked by the ticket that serves it, so the client never ships before the server.
- **Parallel waves are for disjoint files.** Tickets start together only when their file lists don't overlap. When a breakdown has several tickets that could start at once, check their file lists pairwise first, and chain any pair that shares a file.
- **Small tickets.** Each one is a narrow slice a fresh agent can finish and verify in one session: one behaviour, its tests and its docs. Prefer more, smaller tickets with clear blockers over a few big ones. A test seam the later tickets need is its own first ticket.
- **Hidden until done.** When the User-facing feature needs several tickets, keep it behind a flag that tests can switch on. The last ticket removes the flag, blocked by every ticket the feature needs.
- **Labels.** Each ticket gets the area label of the app it changes. A package without a label of its own takes the label of the apps whose behaviour it affects (see **Area labels**). Add `mac` where it applies.
- **Linked to the thread.** Link each ticket to the T3 thread as soon as it's created, inside the loop that files them, not once at the end (see **Link it to the T3 thread** under **Conventions**).

### The dependency diagram

Every spec project's description starts with a **Tickets and their dependencies** section holding a diagram of its tickets: one card per ticket (its `FIT-<n>`, a short title, coloured by the app or package it changes) and an arrow from each blocker to the ticket it blocks, with the tickets that can start now in the top row. Mermaid renders poorly in Linear, and Linear shows no HTML, so the diagram is a PNG:

1. Copy `docs/agents/ticket-dependencies.html` to your scratchpad and fill in its `TICKETS` list with each ticket's id, title, app or package, and blockers. The layout and arrows follow from that list.
2. Render it to a PNG at its own width (760 px): T3's `html_preview` (the screenshot it saves), or any headless browser.
3. Upload it with `PrepareFileUpload` and a `PUT` (see **Attach a file** under **Conventions**).
4. Put the returned markdown at the top of the project description, under `## Tickets and their dependencies`, with one line saying an arrow points from a blocker to the ticket it blocks. Use `UpdateProject` with `project: { id }` and `content: [{ type: "patch", value: "<v4a diff>" }]`, so the spec below stays untouched.

When tickets or their blockers change, re-render and replace the image.

## Tasks for humans

An issue labelled `ready-for-human` (manual setup, dashboard config, secrets, deploys) is done by a person without the agent's context, so its description must be a complete guide they can follow without guessing:

- **Step-by-step guide**: numbered steps in the order to do them, each naming the exact place (service, dashboard page, Vercel project and environment, file path) and the exact action, command or value. Say which steps depend on a PR being merged or deployed first.
- **Environment variables**: when any env var is added, changed or removed, list every one in a table: variable name, app / Vercel project, environment(s) (local, preview, production), the exact value or exactly where to get it (e.g. `openssl rand -hex 32`, the dashboard page holding the key), and whether it's new, changed or removed. Never write "set the usual vars" or point elsewhere for the list.
- **Checklist**: a `- [ ]` checklist covering every required action (one item per variable, setting, deploy and verification), so the person can tick them off and nothing is skipped.
- **Verification**: how to confirm it worked (a request to make, a log or dashboard to check, the expected result).

## When a skill says "publish to the issue tracker"

Create a Linear issue in the Fitme team, then link it to the T3 thread (see **Link it to the T3 thread** under **Conventions**). If what's being published is a spec, create a project instead (see **Specs live in projects**).

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** above.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Map**: a single issue labelled `wayfinder:map`, holding the Notes / Decisions-so-far / Fog body.
- **Child ticket**: a sub-issue of the map (`parent: { id: "<map id>" }`), labelled `wayfinder:<type>` (`research`/`prototype`/`grilling`/`task`). Once claimed, the ticket is assigned to the driving dev.
- **Blocking**: Linear's native blocking relations: `UpdateIssue` on the child with `issueRelations: [{ isBlockedBy: "<blocker id>" }]`. A ticket is unblocked when every blocker is closed. **Closed** means `statusType` is `completed`, `canceled` or `duplicate` (`Done`, `Canceled`, `Duplicate`); any other `statusType` is open.
- **Frontier query**: `RetrieveEntities` on the map, selecting `subIssues: { limit: 50, select: { identifier, title, priority, statusType, assignee, relations } }` (each field `true`, `relations` selected as in **Read an issue**; raise `offset` while `page.hasMore`); keep open, unassigned children, and drop any with an open blocker (a `blockedBy` relation whose issue's `statusType` is open). "Map order" is: highest `priority` first (Urgent, High, Medium, Low, with No priority last), then lowest `FIT-<n>`. Set priorities on the children when the order matters.
- **Claim**: `UpdateIssue` with `assignee: { id }` (your own user id) and `state: { id }` of `In Progress`, the session's first write.
- **Resolve**: `PostComment` with the answer, then `UpdateIssue` with `state: { type: "completed" }`, then append a context pointer (gist + link) to the map's Decisions-so-far.
