/// <reference types="node" />

// Claude Code PreToolUse hook on Bash (.claude/settings.json): refuses a
// command that breaks the AGENTS.md Shell rules. Exit 2 blocks the call and
// shows stderr to the agent; a payload that isn't a Bash call is let through.
//
// It imports nothing but Node's own modules, so it runs in a fresh worktree
// before `pnpm install`. Should the rules ever fail to load, it blocks every
// call rather than exiting 1, which Claude Code reads as a non-blocking error
// and lets the command run unchecked (FIT-992).
import { readFileSync } from "node:fs";
import process from "node:process";

const INSTALL_MESSAGE =
  "run `pnpm install` (or `scripts/setup.sh`) first; the shell-rule hook can't run without node_modules";

/**
 * @param {unknown} value The value to check.
 * @returns {value is Record<string, unknown>} Whether it's a plain object.
 */
const isObject = (value) =>
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- The hook's payload boundary, parsed without zod so it runs before `pnpm install`.
  typeof value === "object" && value !== null;

/**
 * @returns {{ command: string; background: boolean } | null} The Bash call, or null for anything else.
 */
const readBashCall = () => {
  try {
    /** @type {unknown} */
    const payload = JSON.parse(readFileSync(0, "utf-8"));

    if (!isObject(payload) || payload.tool_name !== "Bash") {
      return null;
    }

    const toolInput = payload.tool_input;

    if (
      !isObject(toolInput) ||
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- The hook's payload boundary, parsed without zod so it runs before `pnpm install`.
      typeof toolInput.command !== "string"
    ) {
      return null;
    }

    return {
      background: toolInput.run_in_background === true,
      command: toolInput.command,
    };
  } catch {
    return null;
  }
};

// What the install message asks for, let through while the rules can't load,
// so the hook never blocks its own way out.
const INSTALL_COMMAND =
  /^\s*(?:pnpm install(?: --frozen-lockfile)?|(?:\.|(?:\/[\w.@-]+)+)?\/?scripts\/setup\.sh)\s*$/u;

const call = readBashCall();

/** @type {typeof import("./shell-rules.mjs")} */
let rules;

try {
  rules = await import("./shell-rules.mjs");
} catch (error) {
  if (call !== null && INSTALL_COMMAND.test(call.command)) {
    process.exit(0);
  }

  const cause = error instanceof Error ? ` (${error.message})` : "";
  process.stderr.write(`${INSTALL_MESSAGE}${cause}\n`);
  process.exit(2);
}

if (call !== null) {
  const violations = rules.findShellRuleViolations(call.command, {
    background: call.background,
    projectDir: process.env.CLAUDE_PROJECT_DIR,
  });

  if (violations.length > 0) {
    process.stderr.write(
      `${violations.map((violation) => violation.reason).join("\n")}\n`
    );
    process.exit(2);
  }
}
