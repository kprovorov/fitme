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
 * Runs a hook command in a new directory holding the given files, with the
 * formatter stood in for.
 * @param {string[]} command The command and its arguments.
 * @param {{ cwd?: string; files: Record<string, string>; input: string | ((dir: string) => string); status?: number }} options Where it runs (the new directory unless given), the files by their path in it, the hook's input and the formatter's exit status.
 */
const runCommand = (
  [executable, ...commandArgs],
  { cwd, files, input: inputOf, status = 0 }
) => {
  const dir = mkdtempSync(path.join(tmpdir(), "format-hook-"));

  try {
    const work = path.join(dir, "work");
    const bin = path.join(dir, "bin");
    const args = path.join(dir, "args");
    const input = typeof inputOf === "string" ? inputOf : inputOf(work);

    mkdirSync(work);
    mkdirSync(bin);
    writeFileSync(path.join(bin, "pnpm"), FAKE_PNPM, { mode: 0o755 });

    for (const [name, content] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(work, name)), { recursive: true });
      writeFileSync(path.join(work, name), content);
    }

    const result = spawnSync(executable, commandArgs, {
      cwd: cwd ?? work,
      encoding: "utf-8",
      env: {
        ...process.env,
        FAKE_PNPM_DIR: dir,
        FAKE_PNPM_STATUS: String(status),
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
      },
      input,
    });

    const received = existsSync(args)
      ? readFileSync(path.join(dir, "input"), "utf-8")
      : null;

    return {
      formatter:
        received === null
          ? null
          : {
              args: readFileSync(args, "utf-8").trim(),
              gotSameInput: received === input,
            },
      received,
      status: result.status,
      stderr: result.stderr,
    };
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
};

/**
 * Runs the hook as Claude Code does after an edit.
 * @param {string | null} content The edited file's content, null for a file that's gone.
 * @param {{ payload?: string; status?: number }} [options] The raw input, instead of an edit of that file, and the formatter's exit status.
 */
const runHook = (content, { payload, status } = {}) =>
  runCommand([process.execPath, HOOK], {
    files: content === null ? {} : { "notes.md": content },
    input:
      payload ??
      ((dir) =>
        JSON.stringify({
          hook_event_name: "PostToolUse",
          tool_input: { file_path: path.join(dir, "notes.md") },
          tool_name: "Edit",
        })),
    status,
  });

/**
 * Codex's input after an apply_patch call, in the shape codex-cli 0.180.0 sends.
 * @param {string[]} lines The patch between its Begin and End lines.
 * @returns {string} The hook's input.
 */
const codexPayload = (lines) =>
  JSON.stringify({
    hook_event_name: "PostToolUse",
    tool_input: {
      command: ["*** Begin Patch", ...lines, "*** End Patch"].join("\n"),
    },
    tool_name: "apply_patch",
    tool_response: "Exit code: 0",
  });

/**
 * Runs the hook as Codex does after a patch: in the session's directory, which
 * the patch's paths are relative to.
 * @param {Record<string, string>} files The files as the patch left them.
 * @param {string[]} lines The patch between its Begin and End lines.
 */
const runCodexHook = (files, lines) =>
  runCommand([process.execPath, HOOK], { files, input: codexPayload(lines) });

/**
 * The files the formatter was asked to format, read from its input the way
 * `ultracite fix --hook` reads a patch.
 * @param {string | null} received The formatter's input, null when it never ran.
 * @returns {string[]} Their paths, as the patch writes them.
 */
const patchedFiles = (received) =>
  received === null
    ? []
    : [
        .../** @type {string} */ (
          JSON.parse(received).tool_input.command
        ).matchAll(/^\*\*\* (?:Add File|Update File|Move to): (?<file>.+)$/gmu),
      ].map(([, file]) => file);

const CLEAN = "- one\n- two\n";
const CONFLICTED = "- one\n<<<<<<< HEAD\n- two\n=======\n- three\n>>>>>>> x\n";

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

  for (const payload of [
    "",
    "not JSON",
    "null",
    '{"tool_input":{}}',
    '{"tool_input":{"command":1}}',
  ]) {
    void test(`leaves the input ${JSON.stringify(payload)} to the formatter`, () => {
      assert.deepEqual(runHook("- one\n", { payload }).formatter, FORMATTED);
    });
  }
});

void describe("the PostToolUse format hook after a Codex patch", () => {
  void test("formats files without markers from the patch as it came", () => {
    const result = runCodexHook({ "a.md": CLEAN, "docs/b.md": CLEAN }, [
      "*** Update File: a.md",
      "@@",
      "-- 1",
      "+- one",
      "*** Add File: docs/b.md",
      "+- one",
      "+- two",
    ]);

    assert.deepEqual(result.formatter, FORMATTED);
  });

  for (const action of ["Update", "Add"]) {
    void test(`leaves a file with markers alone (${action} File)`, () => {
      const result = runCodexHook({ "a.md": CONFLICTED }, [
        `*** ${action} File: a.md`,
        "+- one",
      ]);

      assert.equal(result.formatter, null);
      assert.equal(result.status, 0);
      assert.equal(result.stderr, "");
    });
  }

  void test("formats only the files without markers", () => {
    const { formatter, received } = runCodexHook(
      {
        "a.md": CLEAN,
        "app/(tabs)/[id].tsx": "export {};\n",
        "docs/b.md": CONFLICTED,
        "new.md": CONFLICTED,
      },
      [
        "*** Update File: a.md",
        "+- one",
        "*** Update File: docs/b.md",
        "+- one",
        "*** Add File: new.md",
        "+- one",
        "*** Update File: app/(tabs)/[id].tsx",
        "+export {};",
      ]
    );

    assert.equal(formatter?.args, FORMATTED.args);
    assert.deepEqual(patchedFiles(received), ["a.md", "app/(tabs)/[id].tsx"]);
  });

  void test("checks a moved file at its new path", () => {
    const { received } = runCodexHook({ "a.md": CLEAN, "new.md": CONFLICTED }, [
      "*** Update File: old.md",
      "*** Move to: new.md",
      "+- one",
      "*** Update File: a.md",
      "+- one",
    ]);

    assert.ok(!patchedFiles(received).includes("new.md"));
    assert.ok(patchedFiles(received).includes("a.md"));
  });

  void test("leaves a moved file with markers alone when it's the only one", () => {
    const { received } = runCodexHook({ "new.md": CONFLICTED }, [
      "*** Update File: old.md",
      "*** Move to: new.md",
      "+- one",
    ]);

    assert.ok(!patchedFiles(received).includes("new.md"));
  });

  void test("formats a moved file without markers", () => {
    const { formatter } = runCodexHook({ "new.md": CLEAN }, [
      "*** Update File: old.md",
      "*** Move to: new.md",
      "+- one",
    ]);

    assert.deepEqual(formatter, FORMATTED);
  });

  void test("takes no file name from the lines a patch adds", () => {
    const { formatter } = runCodexHook({ "a.md": CLEAN, "b.md": CONFLICTED }, [
      "*** Update File: a.md",
      "+*** Update File: b.md",
    ]);

    assert.deepEqual(formatter, FORMATTED);
  });

  // Codex runs the command in the session's directory, which needn't be the
  // checkout's root.
  for (const [name, content, formatter] of /** @type {const} */ ([
    ["formats a file without markers", CLEAN, FORMATTED],
    ["leaves a file with markers alone", CONFLICTED, null],
  ])) {
    void test(`${name} through .codex/hooks.json, from a subdirectory`, () => {
      const [{ hooks, matcher }] = JSON.parse(
        readFileSync(
          new URL("../../.codex/hooks.json", import.meta.url),
          "utf-8"
        )
      ).hooks.PostToolUse;

      const result = runCommand(["sh", "-c", hooks[0].command], {
        cwd: path.dirname(HOOK),
        files: { "a.md": content },
        input: (dir) =>
          codexPayload([`*** Update File: ${path.join(dir, "a.md")}`]),
      });

      assert.equal(matcher, "apply_patch");
      assert.deepEqual(result.formatter, formatter);
      assert.equal(result.status, 0);
      assert.equal(result.stderr, formatter ? "formatter output\n" : "");
    });
  }
});
