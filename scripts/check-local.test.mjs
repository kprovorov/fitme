/// <reference types="node" />

import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPTS = fileURLToPath(new URL(".", import.meta.url));

/**
 * A throwaway repository holding the script, whose `origin/main` is its first
 * commit, and a `pnpm` that records its arguments and turbo's cap instead of
 * running anything.
 *
 * @param {{ failing?: string }} [options] `failing`: the tool that exits 1.
 */
const sandbox = ({ failing = "none" } = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fitme-check-local-"));
  const repo = path.join(dir, "repo");
  const bin = path.join(dir, "bin");
  const calls = path.join(dir, "calls");

  /** @param {string[]} args git's arguments. */
  const git = (...args) => {
    execFileSync(
      "git",
      ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args],
      { cwd: repo, stdio: "ignore" }
    );
  };

  /**
   * @param {string} file The file's path in the repository.
   * @param {string} text What it holds.
   */
  const write = (file, text) => {
    fs.writeFileSync(path.join(repo, file), text);
  };

  fs.mkdirSync(path.join(repo, "scripts"), { recursive: true });
  fs.mkdirSync(bin);

  for (const script of ["check-local.sh", "with-check-lock.sh"]) {
    fs.copyFileSync(
      path.join(SCRIPTS, script),
      path.join(repo, "scripts", script)
    );
  }

  fs.writeFileSync(
    path.join(bin, "pnpm"),
    `#!/bin/sh
{ printf '%s|' "$TURBO_CONCURRENCY" "$@"; echo; } >> "${calls}"
[ "$2" != "${failing}" ]
`,
    { mode: 0o755 }
  );

  write("kept.ts", "export const kept = 1;\n");
  write("before.ts", "export const moved = 1;\n");
  git("init", "-b", "main");
  git("add", ".");
  git("commit", "--no-gpg-sign", "-m", "first");
  git("update-ref", "refs/remotes/origin/main", "HEAD");

  const env = {
    ...process.env,
    FITME_CHECK_LOCK_DIR: path.join(dir, "locks"),
    FITME_CHECK_LOCK_HELD: "",
    PATH: `${bin}:${process.env.PATH}`,
    TURBO_CONCURRENCY: "",
  };

  /**
   * @param {string[]} args The script's arguments.
   * @param {Record<string, string>} [overrides] Environment overrides.
   */
  const run = (args = [], overrides = {}) => {
    const { status } = spawnSync(
      path.join(repo, "scripts", "check-local.sh"),
      args,
      {
        cwd: repo,
        encoding: "utf-8",
        env: { ...env, ...overrides },
        timeout: 10_000,
      }
    );

    return {
      calls: fs.existsSync(calls)
        ? fs.readFileSync(calls, "utf-8").trim().split("\n")
        : [],
      status,
    };
  };

  const base = execFileSync("git", ["rev-parse", "origin/main"], {
    cwd: repo,
    encoding: "utf-8",
  }).trim();

  return {
    bin,
    dir,
    env,
    git,
    repo,
    run,
    turbo: `2|exec|turbo|run|test|typecheck|--filter=...[${base}]|`,
    write,
  };
};

const LINT = "2|exec|ultracite|check|--no-error-on-unmatched-pattern|";

void test("lints the changed files, then runs turbo on what changed, capped", () => {
  const { git, repo, run, turbo, write } = sandbox();

  write("committed file.ts", "export const committed = 1;\n");
  git("add", ".");
  git("commit", "--no-gpg-sign", "-m", "second");
  write("kept.ts", "export const kept = 2;\n");
  // The old path is gone, so only the new one is linted.
  fs.renameSync(path.join(repo, "before.ts"), path.join(repo, "untracked.ts"));

  assert.deepEqual(run(), {
    calls: [`${LINT}committed file.ts|kept.ts|untracked.ts|`, turbo],
    status: 0,
  });
});

void test("skips the lint when no file changed", () => {
  const { run, turbo } = sandbox();

  assert.deepEqual(run(), { calls: [turbo], status: 0 });
});

void test("runs once when it can't take a slot", () => {
  const { run, turbo, write } = sandbox();

  write("scripts/not-a-dir", "");

  const { calls, status } = run([], {
    FITME_CHECK_LOCK_DIR: "scripts/not-a-dir/locks",
  });

  assert.deepEqual(calls, [`${LINT}scripts/not-a-dir|`, turbo]);
  assert.equal(status, 0);
});

void test("stopping it stops the tool it runs", async () => {
  const { bin, dir, env, repo } = sandbox();
  const pidFile = path.join(dir, "pid");

  // Stands in for turbo: runs until it's stopped.
  fs.writeFileSync(
    path.join(bin, "pnpm"),
    `#!/bin/sh\necho $$ > "${pidFile}.new"\nmv "${pidFile}.new" "${pidFile}"\nexec sleep 30\n`
  );

  const child = spawn(path.join(repo, "scripts", "check-local.sh"), {
    cwd: repo,
    env,
    stdio: "ignore",
  });

  const exited = new Promise((resolve) => {
    child.on("exit", resolve);
  });

  while (!fs.existsSync(pidFile)) {
    // oxlint-disable-next-line no-await-in-loop -- Polling a file the child writes.
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
  }

  const pid = Number(fs.readFileSync(pidFile, "utf-8"));

  child.kill("SIGTERM");

  assert.equal(await exited, 143);
  assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
});

void test("passes its arguments on to turbo", () => {
  const { run, turbo } = sandbox();

  assert.deepEqual(run(["--force"]).calls, [`${turbo}--force|`]);
});

for (const failing of ["ultracite", "turbo"]) {
  void test(`runs both and fails when ${failing} fails`, () => {
    const { run, write } = sandbox({ failing });

    write("kept.ts", "export const kept = 2;\n");

    const { calls, status } = run();

    assert.equal(calls.length, 2);
    assert.equal(status, 1);
  });
}
