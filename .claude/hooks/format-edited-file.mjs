/// <reference types="node" />

// Claude Code PostToolUse hook on Write and Edit (.claude/settings.json):
// formats the edited file with `ultracite fix --hook`, unless it still has a
// conflict marker. In Markdown the formatter takes the markers for text and
// rewrites them (`=======` joins the line above), so .husky/pre-commit no
// longer sees a hunk nobody resolved (FIT-1410).
//
// Like check-shell-command.mjs it imports nothing but Node's own modules.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import process from "node:process";
import { text } from "node:stream/consumers";

// The markers .husky/pre-commit refuses.
const CONFLICT_MARKER = /^(?:(?:<{7}|>{7}|\|{7})(?: |$)|={7}$)/mu;

/**
 * Whether the edited file still has a conflict marker. A payload that names no
 * file, or a file that can't be read, is left to ultracite.
 * @param {string} payload The hook's input.
 * @returns {boolean} Whether to leave the file as it is.
 */
const hasConflictMarker = (payload) => {
  try {
    return CONFLICT_MARKER.test(
      readFileSync(JSON.parse(payload).tool_input.file_path, "utf-8")
    );
  } catch {
    return false;
  }
};

const payload = await text(process.stdin);

if (!hasConflictMarker(payload)) {
  const { error, status } = spawnSync(
    "pnpm",
    ["exec", "ultracite", "fix", "--hook"],
    { input: payload, stdio: ["pipe", "inherit", "inherit"] }
  );

  if (error) {
    process.stderr.write(`${error.message}\n`);
  }

  process.exitCode = status ?? 1;
}
