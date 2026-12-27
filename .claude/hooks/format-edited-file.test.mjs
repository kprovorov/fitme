/// <reference types="node" />
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const HOOK = fileURLToPath(new URL("format-edited-file.mjs", import.meta.url));

// Stands in for pnpm, so the tests run with no node_modules: records its
// arguments and input, then exits with the status it's given.
const FAKE_PNPM = `#!/bin/sh
echo "$*" > "$FAKE_PNPM_DIR/args"
cat > "$FAKE_PNPM_DIR/input"
echo "formatter output" >&2
exit "$FAKE_PNPM_STATUS"
`;

/**
 * Runs the hook as Claude Code does after an edit.
 * @param {string | null} content The edited file's content, null for a file that's gone.
 * @param {{ payload?: string; status?: number }} [options] The raw input, instead of an edit of that file, and the formatter's exit status.
 */
const runHook = (content, { payload, status = 0 } = {}) => {
  const dir = mkdtempSync(path.join(tmpdir(), "format-hook-"));

  try {
    const bin = path.join(dir, "bin");
    const file = path.join(dir, "notes.md");
    const args = path.join(dir, "args");

    mkdirSync(bin);
    writeFileSync(path.join(bin, "pnpm"), FAKE_PNPM, { mode: 0o755 });

    if (content !== null) {
      writeFileSync(file, content);
    }

    const input =
      payload ??
      JSON.stringify({
        hook_event_name: "PostToolUse",
        tool_input: { file_path: file },
        tool_name: "Edit",
      });

    const result = spawnSync(process.execPath, [HOOK], {
      encoding: "utf-8",
      env: {
        ...process.env,
        FAKE_PNPM_DIR: dir,
        FAKE_PNPM_STATUS: String(status),
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
      },
      input,
    });

    return {
      formatter: existsSync(args)
        ? {
            args: readFileSync(args, "utf-8").trim(),
            gotSameInput:
              readFileSync(path.join(dir, "input"), "utf-8") === input,
          }
        : null,
      status: result.status,
      stderr: result.stderr,
    };
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
};

const FORMATTED = { args: "exec ultracite fix --hook", gotSameInput: true };

void describe("the PostToolUse format hook", () => {
  for (const [name, lines] of /** @type {[string, string[]][]} */ ([
    [
      "a whole conflict hunk",
      [
        "- one",
        "<<<<<<< HEAD",
        "- two",
        "=======",
        "- three",
        ">>>>>>> origin/main",
      ],
    ],
    ["only the opening marker", ["- one", "<<<<<<< HEAD", "- two"]],
    ["only the base marker", ["- one", "||||||| 5eb4da7f", "- two"]],
    ["only the separator", ["- one", "=======", "- two"]],
    ["only the closing marker", ["- one", ">>>>>>> origin/main"]],
    ["a marker with no label", ["- one", "<<<<<<<", "- two"]],
    ["a marker on the first line", ["<<<<<<< HEAD", "- two"]],
  ])) {
    void test(`leaves a file with ${name} alone`, () => {
      const result = runHook(`${lines.join("\n")}\n`);

      assert.equal(result.formatter, null);
      assert.equal(result.status, 0);
      assert.equal(result.stderr, "");
    });
  }

  for (const [name, content] of [
    ["no marker", "- one\n- two\n"],
    ["a marker inside a line", "Refuses `<<<<<<<` and `=======`.\n"],
    ["an indented marker", "- one\n  <<<<<<< HEAD\n"],
    ["a longer heading underline", "Notes\n========\n"],
  ]) {
    void test(`formats a file with ${name}`, () => {
      assert.deepEqual(runHook(content).formatter, FORMATTED);
    });
  }

  void test("answers with the formatter's own status and output", () => {
    const result = runHook("- one\n", { status: 2 });

    assert.equal(result.status, 2);
    assert.equal(result.stderr, "formatter output\n");
  });

  void test("leaves a file it can't read to the formatter", () => {
    assert.deepEqual(runHook(null).formatter, FORMATTED);
  });

  for (const payload of ["", "not JSON", "null", '{"tool_input":{}}']) {
    void test(`leaves the input ${JSON.stringify(payload)} to the formatter`, () => {
      assert.deepEqual(runHook("- one\n", { payload }).formatter, FORMATTED);
    });
  }
});
