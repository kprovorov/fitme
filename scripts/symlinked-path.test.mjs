/// <reference types="node" />

// Runs the scripts that have a command line through a symlinked folder. Node
// resolves symlinks in `import.meta.filename` but not in `process.argv[1]`, so
// a script comparing the two did nothing there and still exited 0 (FIT-1411):
// macOS's temp folder is behind a symlink, Linux's isn't, hence the link here.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";

const SCRIPTS = import.meta.dirname;
const USAGE = /usage/iu;

const base = fs.mkdtempSync(path.join(os.tmpdir(), "symlinked-path-"));
const linked = path.join(base, "scripts");

fs.symlinkSync(SCRIPTS, linked);

after(() => {
  fs.rmSync(base, { force: true, recursive: true });
});

/**
 * @param {string} script A script's file name.
 * @param {string[]} args Its arguments.
 */
const runLinked = (script, args) =>
  spawnSync(process.execPath, [path.join(linked, script), ...args], {
    encoding: "utf-8",
  });

// Arguments that make each script answer without doing any work, and what it
// answers. A new script with a command line goes here. Some work on the real
// checkout or /tmp when given none (mobile-types, stale-beam-dumps).
/** @type {[script: string, args: string[], answer: RegExp][]} */
const COMMAND_LINES = [
  ["app-store-screenshots.mjs", [], USAGE],
  ["marketing-content.mjs", [], USAGE],
  ["marketing-dispatch.mjs", [], USAGE],
  ["marketing-library.mjs", [], USAGE],
  ["marketing-screenshots.mjs", [], USAGE],
  ["mobile-types.mjs", ["--unknown"], /Unknown option '--unknown'/u],
  ["rewrite-env.mjs", [], USAGE],
  ["sim-loop.mjs", [], /unknown command/u],
  [
    "stale-beam-dumps.mjs",
    [path.join(base, "missing")],
    /No stale BEAM perf\/jit dumps/u,
  ],
  ["stale-stacks.mjs", [], USAGE],
  ["v2-stacks.mjs", [], USAGE],
];

void describe("a script started through a symlinked folder", () => {
  for (const [script, args, answer] of COMMAND_LINES) {
    void test(`${script} runs`, () => {
      const { stderr, stdout } = runLinked(script, args);

      assert.match(stdout + stderr, answer);
    });
  }

  // It prints nothing, so it's seen by the stub it deletes.
  void test("prune-git-hooks.mjs runs", () => {
    const huskyDir = path.join(base, "husky");
    const stub = path.join(huskyDir, "_", "pre-push");
    fs.mkdirSync(path.dirname(stub), { recursive: true });
    fs.writeFileSync(stub, "");

    const { status, stderr } = runLinked("prune-git-hooks.mjs", [huskyDir]);

    assert.equal(status, 0, stderr);
    assert.equal(fs.existsSync(stub), false);
  });
});

void test("no script tells how it was started from process.argv[1]", () => {
  const offenders = fs
    .readdirSync(SCRIPTS)
    .filter((name) => name.endsWith(".mjs") && !name.endsWith(".test.mjs"))
    .filter((name) =>
      fs
        .readFileSync(path.join(SCRIPTS, name), "utf-8")
        .includes("process.argv[1]")
    );

  assert.deepEqual(offenders, [], "use `import.meta.main` instead");
});
