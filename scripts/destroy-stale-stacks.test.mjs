/// <reference types="node" />

// Runs scripts/destroy-stale-stacks.sh and scripts/settle.sh in a throwaway
// copy of the repository layout, with a stand-in `pnpm` on PATH that answers
// `supabase stack list` from a file and records every call. No Supabase CLI,
// stack or network is touched.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";

const COULDNT_DESTROY =
  /^error: couldn't destroy Supabase stack\(s\) gone-a: .*Unrecognized flag/mu;

const COULDNT_LIST =
  /^error: couldn't list the local Supabase stacks: list exploded/mu;

const REFUSING_MAIN =
  /refusing to destroy the main checkout's Supabase stacks/u;

const TIMESTAMPED = /^\[\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\] /mu;
const UNRECOGNIZED_FLAG = /Unrecognized flag/u;
const MAIN_LEFT_ALONE = /main checkout: leaving its Supabase stack alone/iu;

const SCRIPTS = import.meta.dirname;

const COPIED = [
  "destroy-stale-stacks.sh",
  "settle.sh",
  "stale-stacks.mjs",
  "stale-beam-dumps.mjs",
  "v2-stacks.mjs",
];

const FAKE_PNPM = `#!/bin/sh
echo "$*" >>"$PNPM_CALLS"
case "$*" in
  "exec supabase stack list"*)
    if [ -n "$FAIL_LIST" ]; then echo "list exploded" >&2; exit 1; fi
    cat "$STACKS_JSON"
    ;;
  "exec supabase stack destroy"*)
    if [ -n "$FAIL_DESTROY" ]; then
      echo "Warning: something harmless"
      echo '{"_tag":"Error","error":{"code":"UnrecognizedOption","message":"Unrecognized flag"}}'
      exit 1
    fi
    ;;
esac
`;

/** @type {string[]} */
const tempDirs = [];

after(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { force: true, recursive: true });
  }
});

/** @param {string} dir A checkout to give a copy of the scripts. */
const checkout = (dir) => {
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  fs.mkdirSync(path.join(dir, "packages/supabase"), { recursive: true });

  for (const name of COPIED) {
    fs.copyFileSync(path.join(SCRIPTS, name), path.join(dir, "scripts", name));
  }

  return dir;
};

/**
 * A machine with a main checkout, one worktree and the stacks `stack list`
 * answers, each as [id, checkout].
 *
 * @param {(dirs: {main: string, worktree: string, gone: string}) => [string, string][]} stacks Which stacks `stack list` answers.
 */
const machine = (stacks) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "destroy-stacks-"));
  tempDirs.push(base);

  const main = checkout(path.join(base, "main"));
  const worktree = checkout(path.join(base, "worktree"));
  const gone = path.join(base, "gone");
  const bin = path.join(base, "bin");
  const home = path.join(base, "home");
  fs.mkdirSync(bin);
  fs.mkdirSync(home);
  fs.writeFileSync(path.join(bin, "pnpm"), FAKE_PNPM, { mode: 0o755 });

  const listed = stacks({ gone, main, worktree }).map(([id, root]) => ({
    branch_context: "refs/heads/x",
    id,
    project_root: path.join(root, "packages/supabase"),
  }));

  fs.writeFileSync(
    path.join(base, "stacks.json"),
    `${JSON.stringify({ stacks: listed })}\n`
  );

  /**
   * @param {string} script A script of the worktree's copy.
   * @param {string[]} args Its arguments.
   * @param {Record<string, string>} [env] Extra environment.
   */
  const run = (script, args = [], env = {}) => {
    const result = spawnSync(path.join(worktree, "scripts", script), args, {
      cwd: worktree,
      encoding: "utf-8",
      env: {
        FITME_BEAM_DUMP_DIR: path.join(base, "dumps"),
        HOME: home,
        PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
        PNPM_CALLS: path.join(base, "calls.log"),
        STACKS_JSON: path.join(base, "stacks.json"),
        T3CODE_PROJECT_ROOT: main,
        T3CODE_WORKTREE_PATH: worktree,
        ...env,
      },
    });

    const callsFile = path.join(base, "calls.log");

    const calls = fs.existsSync(callsFile)
      ? fs.readFileSync(callsFile, "utf-8").trim().split("\n")
      : [];

    return { ...result, calls };
  };

  return { gone, main, run, worktree };
};

/** @param {string[]} calls The stand-in pnpm's calls. */
const destroyCalls = (calls) =>
  calls.filter((call) => call.startsWith("exec supabase stack destroy"));

void describe("destroy-stale-stacks.sh", () => {
  void test("destroys the stacks of checkouts that are gone, by --stack", () => {
    const { run } = machine(({ gone, main, worktree }) => [
      ["main-id", main],
      ["live-id", worktree],
      ["gone-a", gone],
      ["gone-b", `${gone}-too`],
    ]);

    const result = run("destroy-stale-stacks.sh");

    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(destroyCalls(result.calls), [
      "exec supabase stack destroy --stack gone-a --stack gone-b --yes",
    ]);
  });

  void test("fails naming the stacks and the CLI's reason when destroy fails", () => {
    const { run } = machine(({ gone }) => [["gone-a", gone]]);

    const result = run("destroy-stale-stacks.sh", [], { FAIL_DESTROY: "1" });

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, COULDNT_DESTROY);
  });

  void test("refuses the main checkout, destroying nothing", () => {
    const { main, run } = machine(({ main: root }) => [["main-id", root]]);

    const result = run("destroy-stale-stacks.sh", [main]);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, REFUSING_MAIN);
    assert.deepEqual(destroyCalls(result.calls), []);
  });

  void test("fails when the stacks can't be listed", () => {
    const { run } = machine(() => []);

    const result = run("destroy-stale-stacks.sh", [], { FAIL_LIST: "1" });

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, COULDNT_LIST);
  });
});

/** @param {string} main The main checkout settle.sh logs to. */
const settleLog = (main) =>
  fs.readFileSync(path.join(main, "scripts/settle.log"), "utf-8");

void describe("settle.sh", () => {
  void test("destroys the worktree's stacks and logs each step", () => {
    const { main, run, worktree } = machine(({ main: root, worktree: own }) => [
      ["main-id", root],
      ["own-a", own],
      ["own-b", own],
    ]);

    const result = run("settle.sh");

    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(destroyCalls(result.calls), [
      "exec supabase stack destroy --stack own-a --stack own-b --yes",
    ]);

    const log = settleLog(main);
    assert.match(log, TIMESTAMPED);
    assert.ok(log.includes(`${worktree}: Destroying own-a`), log);
    assert.ok(log.includes(`${worktree}: settled`), log);
  });

  void test("fails and logs the worktree and the reason when destroy fails", () => {
    const { main, run, worktree } = machine(({ worktree: own }) => [
      ["own-a", own],
    ]);

    const result = run("settle.sh", [], { FAIL_DESTROY: "1" });

    assert.notEqual(result.status, 0);

    const failure = settleLog(main)
      .split("\n")
      .find((line) => line.includes("failed"));

    assert.ok(failure?.includes(worktree), settleLog(main));
    assert.match(failure ?? "", UNRECOGNIZED_FLAG);
  });

  void test("leaves the main checkout's stack alone, and says so", () => {
    const { main, run } = machine(({ main: root }) => [["main-id", root]]);

    const result = run("settle.sh", [], { T3CODE_WORKTREE_PATH: main });

    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(destroyCalls(result.calls), []);
    assert.match(settleLog(main), MAIN_LEFT_ALONE);
  });
});
