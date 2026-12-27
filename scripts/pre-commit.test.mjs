/// <reference types="node" />

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const PRE_COMMIT = fileURLToPath(
  new URL("../.husky/pre-commit", import.meta.url)
);

const MARKER_ERROR = "error: conflict markers in the staged changes:";

/**
 * Runs the pre-commit hook over one staged file, with gitleaks and pnpm (the
 * formatter) stubbed out.
 * @param {string[]} lines The staged file's lines.
 */
const runPreCommit = (lines) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fitme-pre-commit-"));

  try {
    const bin = path.join(dir, "bin");
    const repo = path.join(dir, "repo");

    fs.mkdirSync(bin);
    fs.mkdirSync(repo);

    for (const name of ["gitleaks", "pnpm"]) {
      fs.writeFileSync(path.join(bin, name), "#!/bin/sh\nexit 0\n", {
        mode: 0o755,
      });
    }

    // A commit's own GIT_* variables would point these at the real repository.
    const env = {
      ...Object.fromEntries(
        Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"))
      ),
      PATH: `${bin}${path.delimiter}${process.env.PATH}`,
    };

    fs.writeFileSync(path.join(repo, "notes.md"), `${lines.join("\n")}\n`);
    execFileSync("git", ["init", "--quiet"], { cwd: repo, env });
    execFileSync("git", ["add", "notes.md"], { cwd: repo, env });

    // `sh -e`, as husky runs it.
    const { status, stderr } = spawnSync("sh", ["-e", PRE_COMMIT], {
      cwd: repo,
      encoding: "utf-8",
      env,
    });

    return { status, stderr };
  } finally {
    fs.rmSync(dir, { force: true, recursive: true });
  }
};

for (const marker of [
  "<<<<<<< HEAD",
  "||||||| 5eb4da7f",
  "=======",
  ">>>>>>> origin/main",
]) {
  void test(`refuses a staged ${marker}`, () => {
    assert.deepEqual(runPreCommit(["- one", marker, "- two"]), {
      status: 1,
      stderr: `${MARKER_ERROR}\n+${marker}\n`,
    });
  });
}

for (const line of [
  "========",
  "======",
  "======= not a marker",
  "Refuses `=======` and `<<<<<<<`.",
]) {
  void test(`lets a staged "${line}" through`, () => {
    assert.deepEqual(runPreCommit(["Notes", line]), { status: 0, stderr: "" });
  });
}
