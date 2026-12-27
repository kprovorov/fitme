/// <reference types="node" />

// The PostToolUse hook of Claude Code (.claude/settings.json, on Write and
// Edit) and Codex (.codex/hooks.json, on apply_patch): formats the edited files
// with `ultracite fix --hook`, but for the ones that still have a conflict
// marker. In Markdown the formatter takes the markers for text and rewrites
// them (`=======` joins the line above), so .husky/pre-commit no longer sees a
// hunk nobody resolved (FIT-1410, FIT-1412).
//
// Like check-shell-command.mjs it imports nothing but Node's own modules.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import process from "node:process";
import { text } from "node:stream/consumers";

// The markers .husky/pre-commit refuses.
const CONFLICT_MARKER = /^(?:(?:<{7}|>{7}|\|{7})(?: |$)|={7}$)/mu;

// The lines naming a file in a Codex patch, as ultracite reads them. A moved
// file has two: the one it had, which is gone by now, and the one it has.
const PATCHED_FILE =
  /^\*\*\* (?:Add File|Update File|Move to): (?<file>.+)$/gmu;

/**
 * Whether a file still has a conflict marker. One that can't be read is left
 * to ultracite.
 * @param {string} file Its path. Codex's are relative to the session's directory, where it runs the hook.
 * @returns {boolean} Whether to leave the file as it is.
 */
const hasConflictMarker = (file) => {
  try {
    return CONFLICT_MARKER.test(readFileSync(file, "utf-8"));
  } catch {
    return false;
  }
};

/**
 * What to hand ultracite: the hook's input as it came, unless a file it names
 * still has a conflict marker. Claude Code names one file. A Codex patch can
 * name several, so the lines naming the ones with a marker are taken out of it.
 * @param {string} payload The hook's input.
 * @returns {string | null} The formatter's input, null when there is nothing to format.
 */
const formatterInput = (payload) => {
  try {
    const hookInput = JSON.parse(payload);
    const { command: patch, file_path: editedFile } = hookInput.tool_input;

    if (editedFile !== undefined) {
      return hasConflictMarker(editedFile) ? null : payload;
    }

    const files = [...patch.matchAll(PATCHED_FILE)].map(([, file]) =>
      file.trim()
    );

    const conflicted = new Set(files.filter(hasConflictMarker));

    if (conflicted.size === 0) {
      return payload;
    }

    if (files.every((file) => conflicted.has(file))) {
      return null;
    }

    const command = patch.replaceAll(PATCHED_FILE, (line, file) =>
      conflicted.has(file.trim()) ? "" : line
    );

    return JSON.stringify({
      ...hookInput,
      tool_input: { ...hookInput.tool_input, command },
    });
  } catch {
    // Not an input of either shape: ultracite's to read.
    return payload;
  }
};

const input = formatterInput(await text(process.stdin));

if (input !== null) {
  const { error, status } = spawnSync(
    "pnpm",
    ["exec", "ultracite", "fix", "--hook"],
    { input, stdio: ["pipe", "inherit", "inherit"] }
  );

  if (error) {
    process.stderr.write(`${error.message}\n`);
  }

  process.exitCode = status ?? 1;
}
