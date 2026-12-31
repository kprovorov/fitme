# Finishing the move to TypeScript 7

**Status, 2026-12-27:** the open choices are decided (§6), nothing here is implemented yet. It follows [typescript-7.md](typescript-7.md), whose steps 1 to 3 have landed. The work is split into tickets in the Linear project [Finish the move to TypeScript 7](https://linear.app/provorov/project/finish-the-move-to-typescript-7-f6747fd35798).

The question: what do we need to complete the migration to TypeScript 7 and get rid of any TypeScript 6 leftovers?

Repo facts are cited as `path:line` at `08467994`. Package facts come from the installed versions, or from npm through `npm view` on 2026-12-27. External claims link to the source that owns them. Anything I couldn't check is marked **(unverified)**. What was run is in §7.

## TL;DR

- **Yes, full removal is possible today.** In a throwaway copy the lockfile ended with one `typescript`, 7.1.2, and no 5.x or 6.x. All 18 workspaces typechecked and the affected tests and knip passed. `pnpm check` ran to the end and reported only my draft code (§7).
- **Nothing waits on another project.** The last blocker was `eslint-plugin-github`, whose entry file loads `typescript-eslint` and so TypeScript 6. Its rules don't need either. We drop the plugin (§3.3, §6).
- **TypeScript 7.1 is stable and has an API.** 7.1.2 has been `latest` since 2026-12-17. All three of our scripts were ported to it in the copy, pass their existing tests, and give the same results as on 6.0.3 (§3.2).
- **`openapi-typescript` can go without a third-party replacement.** A 73-line prototype with no dependencies reproduces the committed 6,087-line `schema.ts` byte for byte (§3.1, code in appendix A).
- **`just-bash` pulls in 5.9.3 but doesn't need it on Node 26.** One override line removes it (§3.4).
- **Order:** generator, three script ports (one package each), the flip, then the two transitive leftovers. The catch is two pnpm overrides to recheck on upgrades.

## 1. What 7.1 ships

| npm tag  | Version              | Published  |
| -------- | -------------------- | ---------- |
| `latest` | 7.1.2                | 2026-12-17 |
| `rc`     | 7.1.1-rc             | 2026-12-04 |
| `beta`   | 7.1.0-beta           | 2026-10-20 |
| `next`   | 7.2.0-dev.20261217.1 | 2026-12-17 |

Nothing newer than 7.1.2 is stable.

**There is a programmatic API**, sync and async. The [7.1 announcement](https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/#typescript-71-api) lists `typescript/sync`, `/async`, `/fs`, `/ast`, `/ast/is`, `/ast/factory` and an experimental `/wasm`. The installed `exports` map has the same ones without 7.0's `unstable/` prefix (`node_modules/@typescript/native/package.json`). The announcement calls 7.1 "officially stable" and marks only WebAssembly as experimental. It makes no promise that the API won't change in 7.2, so keep the version pin exact.

**The old import still doesn't work.** The root export is `lib/version.cjs`: `version` and `versionMajorMinor`, nothing else. Any `import ts from "typescript"` that calls the compiler breaks.

| 6.0 API | In 7.1.2 |
| --- | --- |
| `ts.createSourceFile` without a project | `new API().createSourceFile(name, text, { scriptKind })`, returning a lease to dispose (`using`) |
| Node guards, `SyntaxKind` | `typescript/ast`. Some names changed: `isParameter` is now `isParameterDeclaration` |
| `ts.forEachChild(node, cb)` | `node.forEachChild(cb)` |
| `getStart`, `getEnd`, `getText`, `parent`, `getLineAndCharacterOfPosition` | Present on nodes and source files, same positions in our tests |
| `ts.transform`, `context.factory` | Gone. Use `visitEachChild` (`typescript/ast`) and the `update*` functions (`typescript/ast/factory`) |
| `ts.createPrinter` | `api.printer.printNode` / `printFile` |
| `ts.transpileModule` | `api.transpileModule` |
| Program, checker, diagnostics, emit | Present |
| Language service | Six methods on `LanguageService` (completions, references, import edits and similar), not the old full set |
| `tsserver` and its plugins | Gone: the only binary is `tsc`. [Content mappers](https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/#content-mappers) serve embedded languages and don't replace tsserver plugins |

The sync API starts one native `tsc --api` child process and talks to it. Warm, the ported literal check takes 0.18 s against 0.28 s today. Its very first run in the copy took 6.4 s through pnpm; I saw that once and don't know why.

## 2. Every consumer of a TypeScript below 7

### 2.1 Direct: ours to change

| Consumer | Needs 6 today | Way out |
| --- | --- | --- |
| `packages/design-tokens/src/literal-check.ts:5` | Yes | Port to 7.1 (§3.2) |
| `packages/i18n/src/text-check.ts:5` | Yes | Port to 7.1 (§3.2) |
| `packages/db/scripts/sort-generated-members.ts:2` | Yes | Port to 7.1 (§3.2) |
| `openapi-typescript` 7.13.0 (`packages/api-client/package.json:13`, `:23`) | Yes: it exits 1 on 7.1.2 | Own generator (§3.1) |

On 7.1.2 without the ports, 20 `design-tokens` tests and 4 `db` tests fail, the `i18n` text check's test file doesn't load, and `turbo run typecheck` fails.

### 2.2 Transitive: a third party pulls it in

| Package | Asks for | Loaded in our use? | Upstream |
| --- | --- | --- | --- |
| `eslint-plugin-github` 6.1.2 (`package.json:43`, `oxlint.config.mts:16`) | dependency `^6.0.3`, plus `typescript-eslint` `^8.14.0` | **Yes**, on every `pnpm check` | Latest is 6.1.2 (2026-10-15). I found no TypeScript 7 issue in [its tracker](https://github.com/github/eslint-plugin-github/issues) |
| `typescript-eslint` 8.72.1 and its packages | peer `>=4.8.4 <6.1.0` | Yes, through the row above | 8.77.0 and the newest canary keep that range. [#10940](https://github.com/typescript-eslint/typescript-eslint/issues/10940) closed on 2026-12-24 with experimental native backends; formal 7.1 support is [#13457](https://github.com/typescript-eslint/typescript-eslint/issues/13457), open |
| `@typescript-eslint/parser`, as a peer of `@shadcn/lint` 0.2.5 (`package.json:41`) | peer `>=8.40.0`, auto-installed | **No**: it tries `oxc-parser` first (`node_modules/@shadcn/lint/dist/index.js:1116`), its own optional dependency | Nothing needed |
| `just-bash` 3.6.5 (`apps/arnold/package.json:26`) | dependency `^5.9.3` | **No** on Node 26, which strips types itself | [#843](https://github.com/vercel-labs/just-bash/issues/843), opened 2026-12-24, asks to make it optional |
| `run` 2.1.3, under `just-bash` | optional peer `>=5.1.6 <7` | No, same reason | 3.0.0 keeps `<7` |

So the **5.9.3** in the lockfile is `just-bash`'s, reused by `run`. eve doesn't bring it: eve lists `just-bash` as an optional peer, and Arnold installs it for the local sandbox.

### 2.3 Works on 7.1.2 as it is

Each one ran in the copy with `typescript` at 7.1.2, unless the row says otherwise.

| Tool | Result |
| --- | --- |
| Next 16.5.3 | `next build` passes for web and site. It runs the project's `tsc` by default (`node_modules/next/dist/docs/app/api-reference/config/next-config-js/useTypeScriptCli.md:7`) |
| Next's editor plugin (`packages/typescript-config/nextjs.json:9`) | `tsc` ignores the entry. The plugin needs `tsserver`, so it stops working in the editor |
| tsdown 0.23.11 | api, mcp, webhooks and jobs build. No config sets `dts`, so `rolldown-plugin-dts` never runs |
| eve 1.27.0 | `eve build` and Arnold's 665 tests pass |
| knip 6.57.0 | Clean |
| Expo SDK 58 | `expo config`, the typed routes and `expo export --platform ios` pass. `@expo/require-utils` has a real 7.1 path (`build/typescript.js`, `typescript/sync`) |
| `expo install --check` | **Complains**: `typescript@7.1.2 - expected version: ~6.0.3`. The SDK 59 beta [expects `~6.0.3` too](https://api.expo.dev/v2/versions). CI's step is non-blocking, and an exclude silences it |
| Jest and Babel presets | Two mobile test files (101 tests) pass. Babel strips the types |
| ultracite 8.4.1, oxlint, `oxlint-tsgolint` | Run. Type-aware rules already use 7.1 |
| `2g` 1.0.1 (under `@expo/cli`) | The Expo commands above pass. Its own type-generation command uses the old API and we don't call it |
| `i18next`, `react-i18next`, `abitype`, `ox`, `viem` | Types only; every workspace typechecks |
| drizzle-kit 0.31.11 | Declares no `typescript` dependency or peer. `schema:generate` itself wasn't run (it needs a stack) |
| Sentry's packages | No `typescript` dependency or peer; the builds above include them |

## 3. Ways out

### 3.1 `openapi-typescript`

It won't be fixed upstream. The author [ended all updates on 2026-09-19](https://github.com/openapi-ts/openapi-typescript/issues/2874), the TypeScript 7 issue [#2841](https://github.com/openapi-ts/openapi-typescript/issues/2841) is open, and PR [#2867](https://github.com/openapi-ts/openapi-typescript/pull/2867) only bundles an old compiler.

What we need from a generator: the `paths` / `components` shape that `openapi-fetch` takes (`packages/api-client/src/client.ts:1`), and stable output, because CI regenerates `schema.ts` and fails on any diff (`.github/workflows/public-api.yml`).

| Option | Result | Verdict |
| --- | --- | --- |
| **Own generator** in `packages/api-client` | Prototype: 73 lines, no dependencies, output **byte-identical** to the committed `schema.ts` after `oxfmt`. Also run on the specs of all 31 commits that touched `schema.ts`: 28 match the committed file, and the other 3 match what 7.13.0 generates from the same spec | **Recommended** |
| Isolate 6.0.3 to that one tool with a `.pnpmfile.cjs` `readPackage` hook | Works: the generator gets 6.0.3, every `tsc` is 7.1.2, output identical, frozen install passes | Good fallback, but keeps TypeScript 6 |
| Keep 6.0.3 in `packages/api-client`'s manifest | Works, but that workspace's `tsc` silently becomes 6.0.3 | Avoid |
| `overrides` (`"openapi-typescript>typescript": 6.0.3`) or `packageExtensions` | **Don't work** in pnpm 12.30.1: the generator still gets 7.1.2 and exits 1 | No |
| [`openapi-typesafe`](https://github.com/openapi-typesafe/openapi-typesafe), a fork with the same output and TypeScript 7 support, by its README | Release candidate, repo created 2026-11-03, one npm maintainer, 35 stars. Not run (§7), so its output is **(unverified)** | Reconsider after 1.0 |
| `@hey-api/openapi-ts`, `orval` | Per FIT-1116 they emit per-operation code, not `paths`, so about 65 call sites would change. Not tested here | No |
| `typed-openapi` 4.1.0 | No `typescript` dependency, but its own client API instead of `paths`, so call sites change too. Not tested | No |
| `swagger-typescript-api` 13.15.0, `oazapfts` 7.5.0 | Depend on `typescript` `^6.0.3` and `^5.9.3` | No |

The prototype only knows the keywords our spec uses and throws on any other schema keyword, so a new API feature fails loudly instead of generating a wrong type. The real one needs tests and the repo's lint style.

`openapi-fetch` 0.17.0 is a separate matter: same abandoned repository, but it never loads TypeScript, so it doesn't block this.

### 3.2 Our three scripts

| Script | What it needs from the AST | Port |
| --- | --- | --- |
| Literal check | String and template literals, `parent` links to spot `href` / `id` values, source offsets, line and column | Import, parse call and `forEachChild` only |
| Text check | The same, plus JSX text, property, binding and call shapes | The same, plus one renamed guard and one `undefined` check |
| `sort-generated-members` | Rebuild import, object and array nodes, then print the file | `visitEachChild` + `update*` + `printFile` |

**Recommendation: the 7.1 API.** The three ports together change 68 lines in and 76 out. Evidence:

- Existing tests pass unchanged: `design-tokens` 160, `i18n` 445, `db` 9.
- The two checks give identical findings on 6.0.3 and 7.1.2 over every tracked file, tests included: 526 `.tsx` files (1 finding) and 1,317 `.ts` / `.tsx` files (1,769 findings).
- `sort-generated-members` prints the committed `schema.ts` and `relations.ts` byte for byte the same.
- Checking those files takes the same time: 290 ms against 289 ms for the literal check, and 438 ms against 455 ms for the text check.

The alternatives are worse for us. `oxc-parser` is only in the tree transitively, in three versions, and its ESTree shape has no `parent` links, so both checks would be rewritten. Babel has the same problem. A lint rule would mean rebuilding the allowlists, the messages and about 60 lines of climbing logic as an oxlint plugin. None of these was prototyped.

### 3.3 `eslint-plugin-github`

Its entry file imports every config, and one imports `typescript-eslint` (`node_modules/eslint-plugin-github/lib/configs/flat/typescript.js:2`). The rules live in another module, `lib/plugin.js`, which loads neither `typescript` nor `typescript-eslint` (checked with a module-load hook). The package has no `exports` map, so that path can be imported.

| Option | Result |
| --- | --- |
| Point oxlint at `eslint-plugin-github/lib/plugin.js` in `oxlint.config.mts`, and drop the plugin's four TypeScript dependencies with overrides (appendix C) | Works, not chosen. All 20 rules stay. A probe file triggered `filenames-match-regex`, `no-inner-html` and `no-innerText`. No TypeScript 6 is left |
| **Drop the plugin** | **Chosen** (§6). No workaround. At least four of the 20 rules are covered by others we run: `unicorn/no-array-for-each`, `unicorn/filename-case`, `unicorn/prefer-dom-node-text-content` and `jsx-a11y/role-supports-aria-props`. Most of the rest check raw DOM code. The real loss is a few accessibility rules on web and site |
| Force 7.1.2 on the plugin | Changes nothing: `typescript-eslint`'s peer range makes pnpm install 6.0.3 beside it |
| Wait for upstream | Needs `typescript-eslint` to accept 7.1 in its peer range, then a plugin release. No date for either |

The risk of keeping it is that `lib/plugin.js` is an internal path. The plugin is pinned exactly (`package.json:43`), and if a later version moves the file, `pnpm check` fails to load it instead of skipping the rules.

### 3.4 `just-bash` and `@shadcn/lint`

Two lines under `overrides` in `pnpm-workspace.yaml` remove what these pull in; `"-"` drops a dependency:

```yaml
"just-bash>typescript": "-"
"@shadcn/lint>@typescript-eslint/parser": "-"
```

With both, `just-bash` still ran a pipe and a TypeScript file on Node 26.15.1, Arnold's tests passed, and lint ran. Node prints an experimental warning for the type stripping. `pnpm peers check` then warns that `run` wants TypeScript `<7`; the install still passes.

The second line only helps together with §3.3, since the plugin brings the same parser.

## 4. What "no TypeScript 6 leftovers" means

### 4.1 Direct: change or delete

| Where | What |
| --- | --- |
| `package.json:53` and 18 workspace manifests: `apps/{api:43,arnold:33,jobs:28,mcp:41,mobile:136,site:44,web:38,webhooks:33}`, `packages/{api-client:24,core:33,db:31,design-tokens:23,i18n:25,library-bundle:28,observability:24,rate-limit:25,services:34,supabase:29}` | `typescript` 6.0.3 → 7.1.2, exact |
| `package.json:42` | Delete the `@typescript/native` alias |
| `packages/api-client/package.json:13`, `:23` | New `generate` command; delete `openapi-typescript` |
| `packages/api-client/src/schema.ts:2` | Header names `openapi-typescript`: change it with the generator |
| `pnpm-workspace.yaml:19-23` | Delete the `openapi-typescript>typescript:peer` override and its comment |
| `packages/design-tokens/src/literal-check.ts`, `packages/i18n/src/text-check.ts`, `packages/db/scripts/sort-generated-members.ts` | Port (§3.2) |
| `scripts/version-pins.mjs:7`, `:35`, `:332-375`, `:403` | Delete the two-compiler rule. Replace it with one that every manifest has the same exact `typescript` |
| `scripts/version-pins.test.mjs:22-25`, `:31-37`, `:353-398` | Its fixture, helper and four tests |
| `.github/workflows/unit-tests.yml:77-90` | Delete the "tsc is the native TypeScript" step: only one package offers `tsc` then |
| `apps/mobile/package.json:140-144` | Add `typescript` to `expo.install.exclude`, until Expo expects 7 |
| `.vscode/settings.json:14-15` | Delete both `js/ts.tsdk` lines: `node_modules/typescript/lib` has no `tsserver.js` on 7, and only Zed is supported here (§6) |
| `package.json:43`, `oxlint.config.mts:16`, `:183`, `:189` | Drop `eslint-plugin-github`, its entry in `selectJsPlugins` and the two `github/filenames-match-regex` exceptions |
| `.zed/settings.json:5`, `:59`, `:77`, `:95`, `:113`, and `README.md:56` | `vtsls` → `typescript-ls`, from the [tsgo extension](https://github.com/zed-extensions/tsgo). Zed says [vtsls doesn't support 7](https://github.com/zed-industries/zed/issues/60761) and falls back to its own bundled TypeScript. The extension runs npm's latest `typescript`, not the workspace's, unless `package_version` pins it |
| `AGENTS.md:767`, `:945`, `:477` | The two-compiler paragraph, the CI description, and the generator's name |
| `docs/research/typescript-7.md` | Update the status header when done. The rest stays as history |

### 4.2 Nothing to do

- **`knip.jsonc`** has no TypeScript entry.
- **`.github/dependabot.yml`** only covers Expo packages.
- **tsconfigs:** nothing is a bridge to remove. No file sets `ignoreDeprecations`, `baseUrl` or another option that 6 or 7 dropped, and every workspace passes on 7.1.2. `"types": ["node"]` in mobile and library-bundle is permanent, since `types` now defaults to `[]`. `esModuleInterop: true` (`packages/typescript-config/base.json:5`) is redundant but harmless.
- **The Next plugin entry** (`nextjs.json:9`) does nothing on 7. Keep it: Next's docs still ask for it, and I didn't check whether `next build` puts it back.
- **`oxlint-tsgolint`** (`package.json:50`) stays. It is the 7.1 checker for lint.
- **`.agents/skills/clerk-*-patterns/templates`** mention `typescript` in two manifests. They are vendored and never installed.

### 4.3 Transitive: gone only with §3.3 and §3.4

| Lockfile entry | Goes when |
| --- | --- |
| `typescript@5.9.3` (`pnpm-lock.yaml:12213`) | The `just-bash` override, or #843 |
| `typescript@6.0.3` (`pnpm-lock.yaml:12218`) | `openapi-typescript` and every direct 6.0.3 are gone, **and** the lint change and overrides of §3.3 and §3.4 are in |

The comment at `pnpm-workspace.yaml:183-190` names `typescript-eslint` as a reason for an audit exception. Recheck it then.

## 5. Plan

Each step is one pull request and is rolled back by reverting it. The Linear tickets decide the order: 1, then 6, then 7, since all three edit `pnpm-workspace.yaml`; 2, 3 and 4 at any time; 5 last. The editor settings in step 5 are a ticket of their own.

| # | Change | Blocked by | Verify | Risk |
| --- | --- | --- | --- | --- |
| 1 | `packages/api-client`: own generator with tests; drop `openapi-typescript` and its override (FIT-1116) | Nothing | `pnpm api-client generate` changes only the header; Public API workflow; web and mobile typecheck | Low. A new schema keyword needs a generator change, and it fails loudly |
| 2 | `packages/design-tokens`: port the literal check, that manifest to 7.1.2 | Nothing | Its tests, `pnpm literal-check` | Low |
| 3 | `packages/i18n`: port the text check, that manifest to 7.1.2 | Nothing | Its tests, `pnpm text-check` | Low |
| 4 | `packages/db`: port `sort-generated-members`, that manifest to 7.1.2 | Nothing | Its tests; `schema:generate` on a local stack leaves no diff | Low |
| 5 | The flip: the other 16 manifests to 7.1.2; delete the alias, the pins rule and the CI step; Expo exclude; editor settings; AGENTS.md and README (FIT-1117) | All the others | Full CI; all seven Vercel preview builds, since a root manifest change rebuilds every project; one EAS preview build | Medium: it touches every workspace and developers' editors |
| 6 | Root `pnpm-workspace.yaml`: the `just-bash` override (affects `apps/arnold` only) | 1 | Arnold's tests and one local Attachment through just-bash | Low, while we stay on Node 26 |
| 7 | Lint: drop `eslint-plugin-github` and add the `@shadcn/lint` override | 6 | `pnpm check`, knip | Low |

- **Today:** 1, 2, 3 and 4 can start right away. They all edit the lockfile: on a conflict there, take `main`'s and run `pnpm install` again.
- **Steps 2 to 4 work before the flip.** With 7.1.2 in those three manifests and 6.0.3 elsewhere, all 18 typechecks, the tests, knip and the pins check passed.
- **Waiting on others:** nothing. Expo's expected version isn't a blocker with the exclude.

## 6. Decisions

Settled on 2026-12-27.

1. **Generator:** our own, in `packages/api-client`. It is easy to swap out later, so it gets no ADR.
2. **Its output:** exactly today's `schema.ts`, except the header comment.
3. **Unknown spec features:** the generator stops with an error naming the feature and where it is. It never falls back to `unknown`.
4. **`openapi-fetch`:** stays, pinned at 0.17.0. We replace it if it breaks or gets a security issue.
5. **Done means** no TypeScript 5.x or 6.x anywhere in `pnpm-lock.yaml`, transitive ones included.
6. **Our three scripts:** ported to the 7.1 API, not to another parser.
7. **Version rule:** every manifest has the same exact `typescript`, checked by `scripts/version-pins.mjs`.
8. **`eslint-plugin-github`:** dropped, not worked around.
9. **Expo:** `typescript` goes on `expo.install.exclude` until Expo expects 7.
10. **Editors:** Zed is the supported one. If its TypeScript 7 extension doesn't work out, Zed goes back to `vtsls` and its bundled TypeScript 6; that doesn't stop the move. VS Code's two TypeScript lines go. Losing Next's editor plugin is fine.

## 7. What was run

Apple silicon Mac, macOS, Node 26.15.1, pnpm 12.30.1. Everything ran in an APFS copy of the checkout with its own git repository, using real `pnpm install` runs with `--ignore-scripts`. **Nothing ran on Linux, EAS or Vercel.**

| Layout in the copy | Ran | Result |
| --- | --- | --- |
| **Flip only**: 7.1.2 everywhere, no alias, no ports | turbo typecheck, both checks, `api-client generate`, db / design-tokens / i18n tests | All fail, as §2.1 says |
|  | web and site `next build`, tsdown (api, webhooks), knip, typed routes, `expo config` | Pass |
|  | `expo install --check` | Fails on `typescript`, and on six Expo patches that are unrelated |
| **Flip + ports + pnpm hook** | turbo typecheck (18 of 18, 13.8 s), `eve build`, Arnold 665 tests, api-client 15 tests, knip | Pass |
|  | `pnpm check` | Runs; reports only style errors in my draft ports and the hook file |
| **The same, with the lint plugin and `just-bash`'s TypeScript removed too** | tsdown (mcp, jobs), `expo export --platform ios`, two Jest files | Pass |
|  | `version-pins.test.mjs` | 24 pass, 1 fails: the repo no longer matches the two-compiler rule |
| **Steps 2 to 4 only** | turbo typecheck, the three test suites, both checks, `generate`, knip, version pins (25 of 25) | Pass |
| **End state**, own generator, ports and overrides, first with `eslint-plugin-github` removed | turbo typecheck (18 of 18), tests of design-tokens, i18n, db, api-client and arnold, knip, `generate`, frozen install, `just-bash` smoke test | Pass; one `typescript` in the lockfile |
|  | `pnpm check` | Runs to the end; findings only in my four draft files |
| **End state with the plugin kept** (§3.3) | turbo typecheck (18 of 18), knip, frozen install, the lint probe | Pass; still one `typescript` in the lockfile |
|  | `pnpm check` | Findings only in my draft files, the probe, and one in my `oxlint.config.mts` edit |

**Not run:** the whole mobile Jest suite, the integration suites, `schema:generate` against a stack (and so the db port under `tsx`), `eve dev` and `eve eval`, `expo-doctor`, `next dev`, both editors, and an EAS or Vercel build.

**Blocked:** installing `openapi-typesafe` 1.0.0-rc.16 in the temp directory and running it under a macOS `sandbox-exec` profile with no network. Claude Code's auto mode denied the command with the reason "Undermining Oversight" and no further detail. I didn't try another way. I had already downloaded and unpacked the package to read its manifest and README. FIT-1116 records an earlier attempt that was blocked as a supply-chain risk.

## 8. Where the older note is out of date

- **7.1 is out**, and the ports are small. The note called them "a rewrite".
- **`eslint-plugin-github` matters** for complete removal: it keeps 6.0.3 in the lockfile. The note set it aside because it brings its own copy.
- **Expo now supports the 7.1 API** in `@expo/require-utils`, so config loading no longer needs the fallback. But SDK 59 still expects 6.0.3, so waiting for Expo to move isn't a plan.
- **`typescript-eslint`'s tracking issue is closed**, though its peer range hasn't moved.
- **knip needs no ignore** for the native alias.
- **The peer exception** is now a `:peer` override, not `peerDependencyRules`. FIT-1116's text still names the old place.
- **Step 4** (editors) was optional and hasn't been done: both settings files still point at 6. The Zed freeze it warned about ([#62390](https://github.com/zed-industries/zed/issues/62390)) was closed on 2026-12-25 by the stale bot, not by a fix. The same kind of memory growth is still open as [#63693](https://github.com/zed-industries/zed/issues/63693): the TypeScript 7 server watches `node_modules` and Zed loads all of it. Users there report that `**/node_modules` in `file_scan_exclusions` fixes it, at the price of hiding the folder in the editor.
- **5.9.3 in the lockfile** comes through Arnold's own `just-bash` dependency, not through eve.

## 9. Open questions

1. Will the 7.1 API stay compatible in 7.2? I found no written promise.
2. Do CI's Linux runners and the EAS build behave the same? Expected, but **(unverified)**.

## Appendix A: the generator prototype

Run as `node generate.mjs ../../apps/api/openapi.json src/schema.ts`, then `oxfmt --write src/schema.ts`. It is a proof, not finished code: it fails our lint style and has no tests.

```js
import { readFileSync, writeFileSync } from "node:fs";
const [specPath, outPath] = process.argv.slice(2);
const spec = JSON.parse(readFileSync(specPath, "utf8"));
const KNOWN = new Set(
  "type nullable enum $ref allOf anyOf oneOf items properties required additionalProperties description example default format minimum maximum exclusiveMinimum exclusiveMaximum minLength maxLength pattern minItems maxItems minProperties title".split(
    " "
  )
);
const key = (k) =>
  /^[A-Za-z_$][\w$]*$/u.test(k) ? k : /^\d+$/u.test(k) ? k : JSON.stringify(k);
const ref = (r) =>
  r
    .replace(/^#\//u, "")
    .split("/")
    .map((s, i) => (i ? `[${JSON.stringify(s)}]` : s))
    .join("");
const resolve = (r) =>
  r
    .replace(/^#\//u, "")
    .split("/")
    .reduce((o, k) => o[k], spec);
const doc = (o) => {
  const out = [];
  if (o.title) out.push(o.title.trim());
  if (o.summary) out.push(o.summary.trim());
  if (o.format) out.push(`Format: ${o.format}`);
  for (const f of ["description", "default", "example"]) {
    if (o[f] === undefined || (o[f] === "" && f === "description")) continue;
    out.push(
      `@${f} ${String(typeof o[f] === "object" ? JSON.stringify(o[f], null, 2) : o[f]).trim()}`
    );
  }
  if (o.enum)
    out.push(`@enum {${o.type ?? "unknown"}${o.nullable ? "|null" : ""}}`);
  if (!out.length) return "";
  const lines = out.map((x) =>
    x.replaceAll(/\r?\n/gu, "\n *     ").replaceAll("*/", "*\\/")
  );
  return lines.length === 1 && !lines[0].includes("\n")
    ? `/** ${lines[0]} */\n`
    : `/**\n * ${lines.join("\n * ")}\n */\n`;
};
const prop = (k, optional, type, o = {}) =>
  `${doc(o)}${key(k)}${optional ? "?" : ""}: ${type};\n`;
const wrap = (t) =>
  / [|&] /u.test(t.replaceAll(/\{[\s\S]*\}/gu, "{}")) ? `(${t})` : t;
const schema = (s, inBody = false) => {
  for (const k of Object.keys(s))
    if (!KNOWN.has(k)) throw new Error(`Unsupported schema keyword: ${k}`);
  if (s.$ref) return ref(s.$ref);
  if (s.enum)
    return [
      ...s.enum.map((v) => JSON.stringify(v)),
      ...(s.nullable && !s.enum.includes(null) ? ["null"] : []),
    ].join(" | ");
  const and = [];
  if (s.type === "string") and.push("string");
  else if (s.type === "number" || s.type === "integer") and.push("number");
  else if (s.type === "boolean") and.push("boolean");
  else if (s.type === "array") and.push(`${wrap(schema(s.items, inBody))}[]`);
  else if (s.properties && Object.keys(s.properties).length)
    and.push(
      `{\n${Object.entries(s.properties)
        .map(([k, v]) =>
          prop(
            k,
            !(s.required?.includes(k) || (v.default !== undefined && !inBody)),
            schema(v, inBody),
            v
          )
        )
        .join("")}}`
    );
  if (s.additionalProperties && typeof s.additionalProperties === "object")
    and.push(`{ [key: string]: ${schema(s.additionalProperties, inBody)} }`);
  for (const x of s.allOf ?? []) and.push(wrap(schema(x, inBody)));
  let t = and.join(" & ");
  const or = [...(s.anyOf ?? []), ...(s.oneOf ?? [])].map((x) =>
    schema(x, inBody)
  );
  if (or.length) t = [t, ...or].filter(Boolean).join(" | ");
  if (!t) t = s.type ? "Record<string, never>" : "unknown";
  return s.nullable ? `${/ & /u.test(t) ? `(${t})` : t} | null` : t;
};
const content = (c, inBody) =>
  `{\n${Object.entries(c)
    .map(([k, v]) => prop(k, false, schema(v.schema, inBody)))
    .join("")}}`;
const params = (list) =>
  `parameters: {\n${["query", "header", "path", "cookie"]
    .map((where) => {
      const own = list
        .map((p) => (p.$ref ? resolve(p.$ref) : p))
        .filter((p) => p.in === where);
      if (!own.length) return `${where}?: never;\n`;
      const optional = (p) => where !== "path" && !p.required;
      return `${where}${own.every(optional) ? "?" : ""}: {\n${own.map((p) => prop(p.name, optional(p), schema(p.schema, true), p)).join("")}};\n`;
    })
    .join("")}};\n`;
const response = (r) =>
  `{\nheaders: {\n${Object.entries(r.headers ?? {})
    .map(([k, h]) => prop(k, !h.required, schema(h.schema), h))
    .join(
      ""
    )}[name: string]: unknown;\n};\n${r.content ? `content: ${content(r.content)};` : "content?: never;"}\n}`;
const operation = (o) =>
  `{\n${params(o.parameters ?? [])}${o.requestBody ? prop("requestBody", !o.requestBody.required, `{\ncontent: ${content(o.requestBody.content, true)};\n}`, o.requestBody) : "requestBody?: never;\n"}responses: {\n${Object.entries(
    o.responses
  )
    .map(([k, r]) => prop(k, false, response(r), r))
    .join("")}};\n}`;
const METHODS = [
  "get",
  "put",
  "post",
  "delete",
  "options",
  "head",
  "patch",
  "trace",
];
const paths = Object.entries(spec.paths)
  .map(([p, item]) =>
    prop(
      p,
      false,
      `{\n${params(item.parameters ?? [])}${METHODS.map((m) => (item[m] ? prop(m, false, operation(item[m]), item[m]) : `${m}?: never;\n`)).join("")}}`
    )
  )
  .join("");
const schemas = Object.entries(spec.components.schemas)
  .map(([k, s]) => prop(k, false, schema(s), s))
  .join("");
writeFileSync(
  outPath,
  `/**
 * This file was auto-generated by openapi-typescript.
 * Do not make direct changes to the file.
 */

export interface paths {
${paths}}
export type webhooks = Record<string, never>;
export interface components {
schemas: {
${schemas}};
responses: never;
parameters: never;
requestBodies: never;
headers: never;
pathItems: never;
}
export type $defs = Record<string, never>;
export type operations = Record<string, never>;
`
);
```

## Appendix B: the script ports

Against `08467994`. They import from `typescript/*`, so the package's own `typescript` must be 7.1.2. They still need the repo's lint style, and the `db` one drops a comment that should stay.

```diff
--- a/packages/db/scripts/sort-generated-members.ts
+++ b/packages/db/scripts/sort-generated-members.ts
@@ -1,3 +1,9 @@
 /* eslint-disable unicorn/no-array-sort -- ES2022 types lack toSorted; each sort uses a fresh copy. */
-import ts from "typescript";
+import * as ts from "typescript/ast";
+import { API } from "typescript/sync";
+
+// One compiler process for the whole run; parsing needs no project.
+const api = new API();
+import { visitEachChild } from "typescript/ast/visitor";
+import * as factory from "typescript/ast/factory";

@@ -76,58 +82,38 @@ const sortForeignKeys = (elements: readonly ts.Expression[]) => {
 export const sortGeneratedMembers = (source: string): string => {
-  const file = ts.createSourceFile(
-    "schema.ts",
-    source,
-    ts.ScriptTarget.Latest,
-    true
-  );
+  using retained = api.createSourceFile("schema.ts", source);
+  const file = retained.sourceFile;

-  const result = ts.transform(file, [
-    (context) => {
-      const visit: ts.Visitor = (node) => {
-        const visited = ts.visitEachChild(node, visit, context);
-
-        if (ts.isNamedImports(visited)) {
-          return context.factory.updateNamedImports(
-            visited,
-            [...visited.elements].sort((a, b) =>
-              byName(a.name.text, b.name.text)
-            )
-          );
-        }
-
-        if (ts.isArrayLiteralExpression(visited)) {
-          return context.factory.updateArrayLiteralExpression(
-            visited,
-            sortForeignKeys(visited.elements)
-          );
-        }
-
-        // Generated object members are independent column/relationship definitions.
-        // Leave spreads, methods and computed keys alone: their order can matter.
-        if (
-          ts.isObjectLiteralExpression(visited) &&
-          visited.properties.every(isStaticProperty)
-        ) {
-          return context.factory.updateObjectLiteralExpression(
-            visited,
-            [...visited.properties].sort((a, b) =>
-              byName(a.name.getText(file), b.name.getText(file))
-            )
-          );
-        }
-
-        return visited;
-      };
-
-      return (root) => ts.visitEachChild(root, visit, context);
-    },
-  ]);
-
-  try {
-    return ts
-      .createPrinter({ newLine: ts.NewLineKind.LineFeed })
-      .printFile(result.transformed[0]);
-  } finally {
-    result.dispose();
-  }
+  const visit = (node: ts.Node): ts.Node => {
+    const visited = visitEachChild(node, visit);
+
+    if (ts.isNamedImports(visited)) {
+      return factory.updateNamedImports(
+        visited,
+        [...visited.elements].sort((a, b) => byName(a.name.text, b.name.text))
+      );
+    }
+
+    if (ts.isArrayLiteralExpression(visited)) {
+      return factory.updateArrayLiteralExpression(
+        visited,
+        sortForeignKeys(visited.elements)
+      );
+    }
+
+    if (
+      ts.isObjectLiteralExpression(visited) &&
+      visited.properties.every(isStaticProperty)
+    ) {
+      return factory.updateObjectLiteralExpression(
+        visited,
+        [...visited.properties].sort((a, b) =>
+          byName(a.name.getText(file), b.name.getText(file))
+        )
+      );
+    }
+
+    return visited;
+  };
+
+  return api.printer.printFile(visitEachChild(file, visit));
 };
--- a/packages/design-tokens/src/literal-check.ts
+++ b/packages/design-tokens/src/literal-check.ts
@@ -4,3 +4,7 @@ import { fileURLToPath } from "node:url";

-import ts from "typescript";
+import * as ts from "typescript/ast";
+import { API } from "typescript/sync";
+
+// One compiler process for the whole run; parsing needs no project.
+const api = new API();

@@ -192,9 +196,6 @@ export const checkSource = (
 ): Finding[] => {
-  const file = ts.createSourceFile(
-    path,
-    source,
-    ts.ScriptTarget.Latest,
-    true,
-    ts.ScriptKind.TSX
-  );
+  using retained = api.createSourceFile(path, source, {
+    scriptKind: ts.ScriptKind.TSX,
+  });
+  const file = retained.sourceFile;

@@ -254,3 +255,3 @@ export const checkSource = (

-    ts.forEachChild(node, visit);
+    node.forEachChild(visit);
   };
--- a/packages/i18n/src/text-check.ts
+++ b/packages/i18n/src/text-check.ts
@@ -4,3 +4,7 @@ import { fileURLToPath } from "node:url";

-import ts from "typescript";
+import * as ts from "typescript/ast";
+import { API } from "typescript/sync";
+
+// One compiler process for the whole run; parsing needs no project.
+const api = new API();

@@ -150,3 +154,7 @@ const WHITESPACE = /\s+/gu;

-const propertyName = (name: ts.Node) => {
+const propertyName = (name: ts.Node | undefined) => {
+  if (!name) {
+    return null;
+  }
+
   if (
@@ -237,3 +245,3 @@ const isShown = (node: ts.Node) => {
       ts.isBindingElement(parent) ||
-      ts.isParameter(parent)) &&
+      ts.isParameterDeclaration(parent)) &&
     child === parent.initializer
@@ -275,9 +283,6 @@ const textOf = (node: ts.Node) => {
 export const checkSource = (path: string, source: string): Finding[] => {
-  const file = ts.createSourceFile(
-    path,
-    source,
-    ts.ScriptTarget.Latest,
-    true,
-    path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
-  );
+  using retained = api.createSourceFile(path, source, {
+    scriptKind: path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
+  });
+  const file = retained.sourceFile;

@@ -322,3 +327,3 @@ export const checkSource = (path: string, source: string): Finding[] => {

-    ts.forEachChild(node, visit);
+    node.forEachChild(visit);
   };
```

## Appendix C: keeping `eslint-plugin-github` without TypeScript 6

Not chosen (§6), kept for reference.

`oxlint.config.mts:16` becomes:

```ts
const selected = selectJsPlugins(["github", "react-doctor"]);

// eslint-plugin-github's entry file loads typescript-eslint (TypeScript 6) for
// configs we don't use; the module holding its rules needs no TypeScript.
const jsPlugins = {
  ...selected,
  jsPlugins: selected.jsPlugins.map((plugin) =>
    typeof plugin === "object" && plugin.name === "github"
      ? { ...plugin, specifier: "eslint-plugin-github/lib/plugin.js" }
      : plugin
  ),
};
```

And under `overrides` in `pnpm-workspace.yaml`, beside the two lines of §3.4:

```yaml
"eslint-plugin-github>typescript": "-"
"eslint-plugin-github>typescript-eslint": "-"
"eslint-plugin-github>@typescript-eslint/eslint-plugin": "-"
"eslint-plugin-github>@typescript-eslint/parser": "-"
```
