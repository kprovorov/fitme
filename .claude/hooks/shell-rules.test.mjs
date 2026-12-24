/// <reference types="node" />
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { findShellRuleViolations } from "./shell-rules.mjs";

const REASON = /^AGENTS\.md Shell: /u;
const TIMEOUT_REASON = /macOS has neither `timeout` nor `gtimeout`/u;
const WORD_SPLIT_REASON = /zsh doesn't word-split/u;
const ZSH_PATH_REASON = /zsh ties the lowercase `path` array to `PATH`/u;
const OUTPUT_FORMAT_REASON = /--output-format json/u;
const GITLEAKS_REASON = /gitleaks masks nothing without `--redact`/u;

// A root package script that only names a workspace: `pnpm api …`.
const WORKSPACE_ALIAS = /^pnpm --filter \S+$/u;

// Longer than the hook takes to start and read its stdin.
const LATE_PAYLOAD_MS = 500;

const INSTALL_REASON =
  /run `pnpm install` \(or `scripts\/setup\.sh`\) first; the shell-rule hook can't run without node_modules/u;

/**
 * @param {Parameters<typeof findShellRuleViolations>[0]} command The shell command.
 * @param {Parameters<typeof findShellRuleViolations>[1]} [options] The rule options.
 */
const rulesBroken = (command, options) =>
  findShellRuleViolations(command, options).map((violation) => violation.rule);

void describe("timeout", () => {
  for (const command of [
    "timeout 90 pnpm test:hooks",
    "gtimeout 60 pnpm test:hooks",
    "pnpm install && timeout 120 pnpm test:hooks",
    "FOO=1 timeout 5 node x.js",
    "echo start; timeout 5 node x.js",
    "ls | timeout 5 cat",
  ]) {
    void test(`refuses ${command}`, () => {
      assert.deepEqual(rulesBroken(command), ["timeout"]);
    });
  }

  for (const command of [
    "pnpm test:hooks",
    'echo "timeout 90 is not on macOS"',
    "git commit -m 'drop timeout 60'",
    "grep -n timeout src/app.ts",
    "pnpm test:hooks --testTimeout 5000",
  ]) {
    void test(`allows ${command}`, () => {
      assert.deepEqual(rulesBroken(command), []);
    });
  }
});

void describe("cd", () => {
  for (const command of [
    "cd apps/mobile && pnpm test:hooks",
    "cd ../.. && pnpm install",
    "cd apps/mobile; pnpm test:hooks",
    "pnpm install && cd apps/api && pnpm test:hooks",
    "cd -P apps/mobile && ls",
    "(cd apps/mobile && pnpm test:hooks)",
    "cd apps/mobile",
    "cd ../..",
    "cd ..",
    "cd -P apps/mobile",
    "cd apps/mobile &",
    "pnpm install || cd apps/api",
  ]) {
    void test(`refuses ${command}`, () => {
      assert.deepEqual(rulesBroken(command), ["cd"]);
    });
  }

  for (const command of [
    "cd /Users/me/fitme/apps/mobile && pnpm test:hooks",
    "cd ~/fitme && pnpm test:hooks",
    "cd $HOME/fitme && pnpm test:hooks",
    "cd /Users/me/fitme/apps/mobile",
    "cd ~/fitme",
    "cd ~",
    "cd $HOME/fitme",
    "cd",
    "cd -",
    "cd && ls",
    "git -C apps/mobile status",
    "pnpm --filter @fitme/mobile ios",
    'echo "cd apps/mobile && pnpm test:hooks"',
    "gh pr create --body 'run cd apps/mobile && pnpm test:hooks; done'",
  ]) {
    void test(`allows ${command}`, () => {
      assert.deepEqual(rulesBroken(command), []);
    });
  }
});

void describe("pkill and pgrep", () => {
  for (const command of [
    "pkill -f ultracite",
    "pkill -f 'tsx watch'",
    "pgrep -f vitest",
    "pgrep -fl vitest",
    "pkill -9 -f expo",
    "pkill -u me -f expo",
    "sleep 1; pkill -f 'node .*eve'",
  ]) {
    void test(`refuses ${command}`, () => {
      assert.deepEqual(rulesBroken(command), ["pkill"]);
    });
  }

  for (const command of [
    "pkill -f '[u]ltracite'",
    "pgrep -f '[t]sx watch'",
    "pkill ultracite",
    "pgrep node",
    "kill 12345",
    "pkill -F /tmp/dev.pid",
    'echo "pkill -f ultracite"',
  ]) {
    void test(`allows ${command}`, () => {
      assert.deepEqual(rulesBroken(command), []);
    });
  }
});

void describe("sleep", () => {
  for (const command of [
    "sleep 5",
    "sleep 30 && gh pr checks 12",
    "sleep 1m",
    "sleep 2 3",
    "sleep 0.1h",
    "sleep infinity",
    "while true; do gh pr checks 12; sleep 60; done",
  ]) {
    void test(`refuses ${command}`, () => {
      assert.deepEqual(rulesBroken(command), ["sleep"]);
    });
  }

  for (const command of [
    "sleep 1",
    "sleep 4.5",
    "sleep 2 && curl localhost:3003/health",
    "sleep 60 &",
    "sleep 30 && echo done &",
    'echo "sleep 60"',
    "sleep $DELAY",
  ]) {
    void test(`allows ${command}`, () => {
      assert.deepEqual(rulesBroken(command), []);
    });
  }

  void test("allows a long sleep the Bash tool runs in the background", () => {
    assert.deepEqual(
      rulesBroken("sleep 60 && gh pr checks 12", { background: true }),
      []
    );
  });
});

void describe("text that isn't a command", () => {
  for (const command of [
    "cat > notes.md <<'EOF'\ntimeout 90 pnpm test:hooks\ncd apps/mobile && pnpm test:hooks\npkill -f ultracite\nsleep 60\nEOF",
    "cat <<-EOF\n\tsleep 60\n\tEOF\necho ok",
    'gh pr create --title "chore: hook" --body "$(cat <<\'EOF\'\nBlocks `timeout 90`, `cd apps/mobile && …` and `sleep 60`.\nEOF\n)"',
    'gh pr comment 12 --body "Ran timeout 60; cd apps/mobile; pkill -f x"',
    "git commit -m 'fix: no more sleep 30 && retry'",
    "# sleep 60 first\npnpm test:hooks",
    "grep -rn 'cd apps' docs <<< 'sleep 60'",
    "echo $(echo 'sleep 60')",
    "echo 'unterminated && sleep 60",
  ]) {
    void test(`allows ${JSON.stringify(command)}`, () => {
      assert.deepEqual(rulesBroken(command), []);
    });
  }

  void test("checks the commands after a heredoc", () => {
    assert.deepEqual(
      rulesBroken("cat <<EOF > x\nhello\nEOF\ntimeout 5 pnpm test:hooks"),
      ["timeout"]
    );
  });

  void test("reports every rule a command breaks, each with its reason", () => {
    const violations = findShellRuleViolations(
      "cd apps/mobile && timeout 90 pnpm test:hooks"
    );

    assert.deepEqual(
      violations.map((violation) => violation.rule),
      ["cd", "timeout"]
    );

    for (const { reason } of violations) {
      assert.match(reason, REASON);
    }
  });
});

void describe("the PreToolUse hook", () => {
  const HOOK = fileURLToPath(
    new URL("check-shell-command.mjs", import.meta.url)
  );

  /**
   * @param {unknown} input The hook payload.
   * @param {NodeJS.ProcessEnv} [env] The environment overrides.
   */
  const runHook = (input, env) =>
    spawnSync(process.execPath, [HOOK], {
      encoding: "utf-8",
      env: { ...process.env, ...env },
      input: JSON.stringify(input),
    });

  void test("blocks a broken rule with exit 2 and the reason on stderr", () => {
    const result = runHook({
      tool_input: { command: "timeout 90 pnpm test:hooks" },
      tool_name: "Bash",
    });

    assert.equal(result.status, 2);
    assert.match(result.stderr, TIMEOUT_REASON);
  });

  void test("lets an allowed command through", () => {
    const result = runHook({
      tool_input: { command: "pnpm test:hooks" },
      tool_name: "Bash",
    });

    assert.equal(result.status, 0);
    assert.equal(result.stderr, "");
  });

  void test("lets a long sleep run in the background", () => {
    const result = runHook({
      tool_input: { command: "sleep 60", run_in_background: true },
      tool_name: "Bash",
    });

    assert.equal(result.status, 0);
  });

  void test("waits for a payload that comes after it has started", async () => {
    const hook = spawn(process.execPath, [HOOK], {
      stdio: ["pipe", "ignore", "ignore"],
    });

    const exited = once(hook, "exit");

    await setTimeout(LATE_PAYLOAD_MS);
    hook.stdin.end(
      JSON.stringify({
        tool_input: { command: "timeout 90 pnpm test:hooks" },
        tool_name: "Bash",
      })
    );

    assert.deepEqual(await exited, [2, null]);
  });

  void test("reads the project directory from CLAUDE_PROJECT_DIR", () => {
    /** @param {string} command The shell command. */
    const scan = (command) =>
      runHook(
        { tool_input: { command }, tool_name: "Bash" },
        { CLAUDE_PROJECT_DIR: "/Users/me/fitme" }
      ).status;

    assert.equal(scan("gitleaks dir /Users/me/fitme --redact"), 2);
    assert.equal(scan("gitleaks dir /Users/me/fitme/apps/mobile --redact"), 0);
  });
});

void describe("the PreToolUse hook without node_modules", () => {
  // A fresh worktree runs the hook before `pnpm install`: a copy outside the
  // checkout has no node_modules up its tree, so it can import only Node's
  // own modules, as the hook does there (FIT-992).
  const PROJECT_DIR = "/Users/me/fitme";

  /**
   * @param {{ rulesLoad?: boolean }} [options] Whether the copy's rules load.
   */
  const copyHook = ({ rulesLoad = true } = {}) => {
    const dir = mkdtempSync(path.join(tmpdir(), "shell-rule-hook-"));

    try {
      for (const file of ["check-shell-command.mjs", "shell-rules.mjs"]) {
        copyFileSync(
          fileURLToPath(new URL(file, import.meta.url)),
          path.join(dir, file)
        );
      }

      if (!rulesLoad) {
        writeFileSync(
          path.join(dir, "shell-rules.mjs"),
          'import "a-package-that-is-not-installed";\n'
        );
      }

      return dir;
    } catch (error) {
      rmSync(dir, { force: true, recursive: true });
      throw error;
    }
  };

  /**
   * @param {string} dir The directory holding the copy.
   * @param {unknown} payload The hook payload.
   */
  const runCopy = (dir, payload) => {
    try {
      return spawnSync(
        process.execPath,
        [path.join(dir, "check-shell-command.mjs")],
        {
          cwd: dir,
          encoding: "utf-8",
          env: { ...process.env, CLAUDE_PROJECT_DIR: PROJECT_DIR },
          input: JSON.stringify(payload),
        }
      );
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  };

  /** @param {string} command The shell command. */
  const bash = (command) => ({ tool_input: { command }, tool_name: "Bash" });

  void test("still refuses a broken rule", () => {
    const result = runCopy(copyHook(), bash("timeout 90 pnpm test:hooks"));

    assert.equal(result.status, 2);
    assert.match(result.stderr, TIMEOUT_REASON);
  });

  void test("still lets an allowed command through", () => {
    const result = runCopy(copyHook(), bash("pnpm test:hooks"));

    assert.equal(result.status, 0);
    assert.equal(result.stderr, "");
  });

  void test("blocks a call with the install message when its rules can't load", () => {
    const result = runCopy(
      copyHook({ rulesLoad: false }),
      bash("pnpm test:hooks")
    );

    assert.equal(result.status, 2);
    assert.match(result.stderr, INSTALL_REASON);
  });

  void test("lets a payload that isn't a Bash call through when its rules can't load", () => {
    const result = runCopy(copyHook({ rulesLoad: false }), {
      tool_input: { file_path: "/x" },
      tool_name: "Read",
    });

    assert.equal(result.status, 0);
  });

  for (const [command, status] of /** @type {const} */ ([
    ["pnpm install", 0],
    ["  pnpm  install   --frozen-lockfile ", 0],
    ["pnpm i", 0],
    [`pnpm --dir ${PROJECT_DIR} install`, 0],
    [`pnpm -C ${PROJECT_DIR} install --frozen-lockfile`, 0],
    ["scripts/setup.sh", 0],
    ["./scripts/setup.sh", 0],
    [`${PROJECT_DIR}/scripts/setup.sh`, 0],
    [`bash ${PROJECT_DIR}/scripts/setup.sh`, 0],
    ["/bin/bash scripts/setup.sh", 0],
    ["/tmp/elsewhere/scripts/setup.sh", 2],
    [".scripts/setup.sh", 2],
    ["rm;/x/scripts/setup.sh", 2],
    ["pnpm --dir /tmp/elsewhere install", 2],
    ["pnpm install && cd apps/mobile", 2],
    ["scripts/setup.sh; git commit --no-verify", 2],
  ])) {
    void test(`answers ${command.trim()} with ${status} when its rules can't load`, () => {
      assert.equal(
        runCopy(copyHook({ rulesLoad: false }), bash(command)).status,
        status
      );
    });
  }
});

void describe("wrapped and compound commands", () => {
  for (const [command, rules] of [
    ["env timeout 5 node x.js", ["timeout"]],
    ["sudo -n timeout 5 node x.js", ["timeout"]],
    ["nohup timeout 5 node x.js", ["timeout"]],
    ["command timeout 5 node x.js", ["timeout"]],
    ["/usr/bin/timeout 5 node x.js", ["timeout"]],
    ["exec sleep 60", ["sleep"]],
    ["cd apps/mobile\npnpm test:hooks", ["cd"]],
    ["while true; do sleep 60; done", ["sleep"]],
    ["(sleep 60; echo hi)", ["sleep"]],
  ]) {
    void test(`refuses ${JSON.stringify(command)}`, () => {
      assert.deepEqual(rulesBroken(command), rules);
    });
  }

  for (const command of [
    `git commit -m "$(cat <<'EOF'\nBlocks "cd\n\ntimeout 5 x\nand " here\nEOF\n)"`,
    `gh pr create --body "$(cat <<'EOF'\nDon't "sleep 60\nEOF\n)"`,
    "echo $'it\\'s && sleep 60'",
    "while true; do sleep 10; done &",
    "for f in a b; do sleep 10; done &",
    "{ sleep 10; } &",
    "(sleep 60) &",
    "(sleep 60; echo hi) &",
    "if true; then sleep 10; fi &",
    "wait_up() { sleep 10; }",
    "case $x in a) sleep 1;; esac",
  ]) {
    void test(`allows ${JSON.stringify(command)}`, () => {
      assert.deepEqual(rulesBroken(command), []);
    });
  }
});

void describe("heredocs inside substitutions", () => {
  void test("allows an apostrophe and blocked words in the body", () => {
    const command = `git commit -m "$(cat <<'EOF'\nDon't run \`sleep 60\` or timeout 5.\nEOF\n)" && git push`;
    assert.deepEqual(rulesBroken(command), []);
  });

  void test("checks the command after the substitution", () => {
    const command = "x=$(cat <<'EOF'\nDon't\nEOF\n); timeout 5 y";
    assert.deepEqual(rulesBroken(command), ["timeout"]);
  });
});

void describe("self-matching patterns, introspection, continued lines and case patterns", () => {
  for (const [command, rules] of [
    ["pkill -f 'node.*[0-9]'", ["pkill"]],
    ["pgrep -f 'v[i]test.*'", []],
    ["command -v timeout", []],
    ["command -V gtimeout || echo missing", []],
    ["command timeout 5 x", ["timeout"]],
    ["sleep 60 &&\necho done &", []],
    ["sleep 60 |\ncat &", []],
    ["sleep 60 &&\necho done", ["sleep"]],
    ['case "$cmd" in a) echo a;; timeout) echo unavailable;; esac', []],
    [
      "case $x in\n  sleep|pkill) echo no ;;\n  *) timeout 5 y ;;\nesac",
      ["timeout"],
    ],
  ]) {
    void test(`${JSON.stringify(command)} breaks ${JSON.stringify(rules)}`, () => {
      assert.deepEqual(rulesBroken(command), rules);
    });
  }
});

void describe("expressions, function keywords and long wrapper options", () => {
  for (const [command, rules] of [
    ['[[ "$status" == ok || timeout == "$status" ]]', []],
    ["(( timeout > 0 ))", []],
    ["[[ -n $x ]] && timeout 5 y", ["timeout"]],
    ["(( n > 0 )) && sleep 60", ["sleep"]],
    ["for ((i = 0; i < 3; i++)); do echo $i; done", []],
    ["function noop { :; }; sleep 60", ["sleep"]],
    ["function noop() { sleep 60; }; noop &", []],
    ["env --unset NODE_OPTIONS sleep 60", ["sleep"]],
    ["sudo --user root timeout 5 node x.js", ["timeout"]],
    ["sudo --user=root timeout 5 node x.js", ["timeout"]],
  ]) {
    void test(`${JSON.stringify(command)} breaks ${JSON.stringify(rules)}`, () => {
      assert.deepEqual(rulesBroken(command), rules);
    });
  }
});

void describe("loop headers, arrays, comments in substitutions and regex dialects", () => {
  for (const [command, rules] of [
    ["env -v sleep 60", ["sleep"]],
    ['for timeout in 1 2; do echo "$timeout"; done', []],
    ['for sleep in 1 5 10; do echo "$sleep"; done', []],
    ["for f in a b; do timeout 5 $f; done", ["timeout"]],
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell text, not a template.
    ['checks=(timeout gtimeout); printf "%s\\n" "${checks[@]}"', []],
    ["x=$(printf ok # don't wait here\n); sleep 60", ["sleep"]],
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell text, not a template.
    ['echo "${#x}" && echo $#', []],
    ["pkill -f 'node.*[[:alpha:]]{3}'", ["pkill"]],
    ["pkill -f '[[:alpha:]]ltracite'", []],
    ["pkill -if ULTRACITE", ["pkill"]],
  ]) {
    void test(`${JSON.stringify(command)} breaks ${JSON.stringify(rules)}`, () => {
      assert.deepEqual(rulesBroken(command), rules);
    });
  }
});

void describe("shifts, time options and named descriptors", () => {
  for (const [command, rules] of [
    ["x=$((1 <<\n2)); sleep 60", ["sleep"]],
    ["time -p sleep 60", ["sleep"]],
    ["time -p timeout 5 x", ["timeout"]],
    ["time pnpm test:hooks", []],
    ["{fd}>/dev/null sleep 60", ["sleep"]],
    ["{fd}>/dev/null timeout 5 x", ["timeout"]],
  ]) {
    void test(`${JSON.stringify(command)} breaks ${JSON.stringify(rules)}`, () => {
      assert.deepEqual(rulesBroken(command), rules);
    });
  }
});

void describe("expansion hashes, escaped delimiters and append assignments", () => {
  for (const [command, rules] of [
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell text, not a template.
    ['echo "${label:-hello # world}"; sleep 60', ["sleep"]],
    ["x=$(cat <<\\EOF\ndon't\nEOF\n); sleep 60", ["sleep"]],
    ["PATH+=:/tmp sleep 60", ["sleep"]],
    ["LOG+=more timeout 5 x", ["timeout"]],
    ["list[0]=a timeout 5 x", ["timeout"]],
  ]) {
    void test(`${JSON.stringify(command)} breaks ${JSON.stringify(rules)}`, () => {
      assert.deepEqual(rulesBroken(command), rules);
    });
  }
});

void describe("expansion shifts, timed groups and older-than options", () => {
  for (const [command, rules] of [
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell text, not a template.
    ['echo "${x:-a << b}"; sleep 60', ["sleep"]],
    ["time { sleep 60; }", ["sleep"]],
    ["time -p { timeout 5 x; }", ["timeout"]],
    ["time { sleep 60; } &", []],
    ["pgrep -O 0 -f ultracite", ["pkill"]],
    ["pgrep --older 0 -f ultracite", ["pkill"]],
  ]) {
    void test(`${JSON.stringify(command)} breaks ${JSON.stringify(rules)}`, () => {
      assert.deepEqual(rulesBroken(command), rules);
    });
  }
});

void describe("zsh word-splitting in loop headers", () => {
  for (const command of [
    "for f in $files; do echo $f; done",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell text, not a template.
    "for t in ${ids}; do gh api graphql -f id=$t; done",
    "for f in $files\ndo\n  echo $f\ndone",
    "select f in $files; do echo $f; done",
  ]) {
    void test(`refuses ${JSON.stringify(command)}`, () => {
      assert.deepEqual(rulesBroken(command), ["word-split"]);
    });
  }

  for (const command of [
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell text, not a template.
    'for f in "${files[@]}"; do echo $f; done',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell text, not a template.
    "for f in ${=files}; do echo $f; done",
    'for f in "$file"; do echo $f; done',
    "for f in $a $b; do echo $f; done",
    "for f in a b c; do echo $f; done",
    "for f in $(git ls-files); do echo $f; done",
    "for f; do echo $f; done",
    "for ((i = 0; i < 3; i++)); do echo $i; done",
    "echo 'for f in $files; do x; done'",
  ]) {
    void test(`allows ${JSON.stringify(command)}`, () => {
      assert.deepEqual(rulesBroken(command), []);
    });
  }

  void test("says how to iterate instead", () => {
    const [violation] = findShellRuleViolations("for f in $files; do x; done");
    assert.match(violation.reason, WORD_SPLIT_REASON);
  });
});

void describe("zsh's `path` variable", () => {
  for (const command of [
    "local path=x",
    "path=apps/api; ls $path",
    "path=x node x.js",
    "typeset path=x",
    "typeset -a path",
    "declare path",
    "export path=x",
    "readonly path=x",
    "for path in a b; do echo $path; done",
    "select path in a b; do echo $path; done",
    "git ls-files | while read -r path; do echo $path; done",
    "check() { local path=$1; ls $path; }",
    'echo "$(path=x; echo $path)"',
  ]) {
    void test(`refuses ${JSON.stringify(command)}`, () => {
      assert.deepEqual(rulesBroken(command), ["zsh-path"]);
    });
  }

  for (const command of [
    "local filepath=x",
    "local file=x dir=y",
    "PATH=/usr/bin:$PATH node x.js",
    "path+=(/opt/bin)",
    "for file in a b; do echo $file; done",
    "echo path=x",
    "git commit -m 'local path=x'",
    "grep -rn path src",
    "read -r line",
    "node -e 'const path = require(\"node:path\")'",
  ]) {
    void test(`allows ${JSON.stringify(command)}`, () => {
      assert.deepEqual(rulesBroken(command), []);
    });
  }

  void test("says why and what to name it instead", () => {
    const [violation] = findShellRuleViolations("local path=x");
    assert.match(violation.reason, ZSH_PATH_REASON);
  });
});

void describe("the Supabase CLI's legacy output flag", () => {
  for (const command of [
    "supabase status -o json",
    "supabase status --output json",
    "supabase status --output=json",
    "supabase status -ojson",
    "pnpm exec supabase status -o json",
    "npx supabase status -o env",
    "pnpm --filter @fitme/supabase exec supabase status -o json",
    "pnpm db status -o json",
  ]) {
    void test(`refuses ${command}`, () => {
      assert.deepEqual(rulesBroken(command), ["supabase-output"]);
    });
  }

  for (const command of [
    "supabase status --output-format json",
    "pnpm exec supabase status --output-format=json",
    "pnpm --filter @fitme/supabase exec supabase start",
    "curl -o out.json localhost:54321",
    'echo "supabase status -o json"',
  ]) {
    void test(`allows ${command}`, () => {
      assert.deepEqual(rulesBroken(command), []);
    });
  }

  void test("points at --output-format json", () => {
    const [violation] = findShellRuleViolations("supabase status -o json");
    assert.match(violation.reason, OUTPUT_FORMAT_REASON);
  });
});

void describe("prod secrets in a local shell", () => {
  for (const command of [
    "infisical secrets get X --env=prod",
    "infisical secrets get X --env prod",
    "infisical secrets --env=prod",
    "infisical --env=prod secrets get X",
    "infisical export --env=prod --path=/Api",
    "infisical run --env=prod -- curl https://library.fitmeproject.com",
    'TOKEN=$(infisical secrets get LIBRARY_MCP_SECRET --env=prod --plain); curl -H "Authorization: Bearer $TOKEN" x',
    "for name in A B; do infisical secrets get $name --env=prod --plain; done",
    "infisical secrets set X=1 --env=prod",
    "pnpm exec infisical export --env=prod",
  ]) {
    void test(`refuses ${JSON.stringify(command)}`, () => {
      assert.deepEqual(rulesBroken(command), ["infisical-prod"]);
    });
  }

  for (const command of [
    "infisical secrets get X --env=dev",
    "infisical export --env=dev --path=/Api",
    "infisical run --env=dev -- pnpm dev",
    "infisical secrets set X=1 --env=dev",
    "infisical secrets folders get --env=prod",
    "infisical login",
    'echo "infisical secrets get X --env=prod"',
  ]) {
    void test(`allows ${command}`, () => {
      assert.deepEqual(rulesBroken(command), []);
    });
  }
});

void describe("printing env file values", () => {
  for (const command of [
    "cat apps/api/.env",
    "cat .env.local",
    "head -5 apps/arnold/.env.local",
    "tail apps/mcp/.env",
    "grep SECRET apps/api/.env",
    "less apps/webhooks/.env",
    "sed 's/\\(SECRET\\|KEY\\)=.*/x/' apps/webhooks/.env",
    "sed -n 1,5p apps/api/.env",
    "cut -d= -f2 apps/api/.env",
    "awk -F= '{print $2}' apps/api/.env",
    "cat apps/api/.env | sed 's/=.*//' | cat apps/mcp/.env",
    "cat apps/api/.env | grep LIBRARY",
    "pnpm install && cat apps/api/.env",
  ]) {
    void test(`refuses ${JSON.stringify(command)}`, () => {
      assert.deepEqual(rulesBroken(command), ["env-file"]);
    });
  }

  for (const command of [
    "cut -d= -f1 apps/api/.env",
    "cut -d '=' -f 1 apps/api/.env",
    "sed -E 's/=.*/=…/' apps/api/.env",
    "sed 's/=.*//' apps/api/.env",
    "awk -F= '{print $1}' apps/api/.env",
    "cat apps/api/.env | cut -d= -f1",
    "grep -v '^#' apps/api/.env | cut -d= -f1",
    "grep -q '^CLERK_JWT_KEY=' apps/api/.env",
    "grep -c LIBRARY apps/api/.env",
    "grep -l LIBRARY apps/api/.env apps/mcp/.env",
    "sed -i '' 's/^PORT=.*/PORT=3010/' apps/api/.env",
    "cat apps/api/.env.example",
    "cat apps/api/src/env.ts",
    "cat .envrc",
    "ls -la apps/api/.env",
    'echo "cat apps/api/.env"',
    "cat apps/api/.env |& cut -d= -f1",
  ]) {
    void test(`allows ${JSON.stringify(command)}`, () => {
      assert.deepEqual(rulesBroken(command), []);
    });
  }
});

void describe("test output piped into tail or head", () => {
  // Most of these also skip the check lock, which has its own tests.
  /** @param {string} command The shell command. */
  const truncates = (command) => rulesBroken(command).includes("test-output");

  for (const command of [
    "pnpm test | tail",
    "pnpm test 2>&1 | tail -50",
    "pnpm test |& tail -n 80",
    "pnpm turbo run test typecheck --filter='...[origin/main]' 2>&1 | tail -40",
    "turbo run test | head -100",
    "pnpm --filter @fitme/mobile exec jest --runTestsByPath __tests__/x.test.tsx 2>&1 | tail -30",
    "pnpm --filter @fitme/core exec vitest run src/x.test.ts | tail",
    "pnpm --filter=@fitme/api test 2>&1 | tail",
    "pnpm -C apps/api test | head",
    "pnpm api test | tail",
    "pnpm mcp test:integration 2>&1 | tail -20",
    "pnpm test:hooks | tail -5",
    "pnpm typecheck 2>&1 | head -40",
    "pnpm check:local 2>&1 | tail -40",
    "scripts/check-local.sh | tail",
    "pnpm run test | tail",
    "npx vitest run | tail",
    "npm test | tail",
    "jest x.test.ts | tail",
    "vitest run | head",
    "node --test scripts/*.test.mjs | tail",
    "pnpm test 2>&1 | grep -v PASS | tail -20",
    "turbo typecheck | tail",
    "yarn workspace @fitme/api test | tail",
    "scripts/with-check-lock.sh pnpm turbo run test 2>&1 | tail -40",
    "/abs/scripts/with-check-lock.sh -- pnpm test | tail",
    "time pnpm test | tail",
    "pnpm install && pnpm test | tail",
    'echo "$(pnpm test | tail -1)"',
  ]) {
    void test(`refuses ${JSON.stringify(command)}`, () => {
      assert.equal(truncates(command), true);
    });
  }

  for (const command of [
    "pnpm test > /tmp/checks.log 2>&1",
    "pnpm test > /tmp/checks.log 2>&1; tail -50 /tmp/checks.log",
    "tail -80 /tmp/checks.log",
    "grep -nE 'FAIL|✖' /tmp/checks.log | head -40",
    "cat /tmp/checks.log | tail",
    "pnpm test 2>&1 | tee /tmp/checks.log | tail -40",
    "pnpm test 2>&1 | grep -nE 'FAIL'",
    "git log --oneline | head",
    "pnpm why vitest | head",
    "pnpm ls --depth 0 | head",
    "pnpm add -D vitest | tail",
    "npm view jest version | head",
    "pnpm build 2>&1 | tail",
    "pnpm turbo run build 2>&1 | tail",
    "turbo run build --filter=@fitme/api | head",
    "node scripts/x.mjs | tail",
    "pnpm --filter @fitme/api openapi | tail",
    'echo "pnpm test | tail"',
    "scripts/with-check-lock.sh pnpm test > /tmp/checks.log 2>&1",
    "pnpm check:local > /tmp/checks.log 2>&1",
  ]) {
    void test(`allows ${JSON.stringify(command)}`, () => {
      assert.equal(truncates(command), false);
    });
  }

  void test("tells the agent to keep the whole output in a log", () => {
    const [violation] = findShellRuleViolations("pnpm test | tail");

    assert.match(violation.reason, REASON);
    assert.match(violation.reason, /scratchpad/u);
  });
});

void describe("the check lock wrapper", () => {
  for (const [command, rules] of [
    ["scripts/with-check-lock.sh timeout 600 pnpm test", ["timeout"]],
    ["scripts/with-check-lock.sh cat apps/api/.env", ["env-file"]],
    ["scripts/with-check-lock.sh pnpm turbo run test", []],
  ]) {
    void test(`sees through it in ${JSON.stringify(command)}`, () => {
      assert.deepEqual(rulesBroken(command), rules);
    });
  }
});

void describe("local checks outside the check lock", () => {
  for (const command of [
    // The tools, directly or through a package manager.
    "jest x.test.ts",
    "vitest run",
    "node_modules/.bin/vitest run x.test.ts",
    "ultracite check AGENTS.md",
    "pnpm exec ultracite check .claude/hooks/shell-rules.mjs",
    "pnpm exec ultracite fix",
    "pnpm ultracite check",
    "pnpm --filter @fitme/core exec vitest run src/x.test.ts",
    "pnpm --filter=@fitme/mobile exec jest --runTestsByPath __tests__/x.test.tsx",
    "pnpm --filter @fitme/api exec -- vitest run",
    "pnpm mobile exec jest --runInBand x.test.tsx",
    "npx vitest run",
    "npx ultracite@latest check",
    "pnpm dlx vitest@4 run",
    // Only the tool's own words look something up.
    "pnpm test -- --help",
    "turbo run test -v",
    // turbo's heavy tasks.
    "turbo run test",
    "turbo typecheck",
    "turbo run dev build",
    "turbo --cwd /abs/fitme run lint",
    "turbo run @fitme/api#build",
    "turbo watch test",
    "pnpm turbo run test",
    "pnpm exec turbo run test typecheck --filter=...[origin/main]",
    "pnpm turbo run build --filter=@fitme/api",
    // The root's package scripts.
    "pnpm check",
    "pnpm fix",
    "pnpm test",
    "pnpm run test",
    "pnpm typecheck",
    "pnpm lint",
    "pnpm build",
    "pnpm -C /abs/fitme build",
    "pnpm -r build",
    "npm test",
    // A workspace's.
    "pnpm api test",
    "pnpm mcp test:integration",
    "pnpm arnold typecheck",
    "pnpm run web test",
    "pnpm --filter @fitme/services test:integration",
    "pnpm --filter @fitme/core test:watch",
    "pnpm --dir /abs/fitme/apps/api typecheck",
    "pnpm -r --workspace-concurrency 1 test",
    "yarn workspace @fitme/api test",
    // Wherever the command sits.
    "git fetch origin && pnpm typecheck",
    "FOO=1 pnpm test > /tmp/checks.log 2>&1",
    "time pnpm test",
    "git diff --name-only -z | xargs -0 pnpm exec ultracite check",
    "git diff --name-only | xargs -n 20 pnpm exec ultracite fix",
    'echo "$(pnpm test)"',
    "x=$(pnpm exec ultracite check)",
    "scripts/with-check-lock.sh pnpm check && pnpm typecheck",
    "scripts/with-check-lock.sh pnpm exec jest $(vitest list)",
  ]) {
    void test(`refuses ${JSON.stringify(command)}`, () => {
      assert.deepEqual(rulesBroken(command), ["check-lock"]);
    });
  }

  for (const command of [
    // Behind the wrapper.
    "scripts/with-check-lock.sh pnpm exec ultracite check AGENTS.md",
    "scripts/with-check-lock.sh pnpm --filter @fitme/core exec vitest run src/x.test.ts",
    "scripts/with-check-lock.sh pnpm turbo run test",
    "/abs/fitme/scripts/with-check-lock.sh -- pnpm test > /tmp/checks.log 2>&1",
    "time scripts/with-check-lock.sh env FOO=1 pnpm api test",
    "scripts/with-check-lock.sh pnpm check && scripts/with-check-lock.sh pnpm typecheck",
    'echo "$(scripts/with-check-lock.sh pnpm test)"',
    // These take a slot themselves.
    "pnpm check:local",
    "git diff --name-only -z | xargs -0 scripts/with-check-lock.sh pnpm exec ultracite check",
    "pnpm check:local --force > /tmp/checks.log 2>&1",
    "scripts/check-local.sh",
    // A dev server would hold a slot for as long as it runs.
    "turbo run dev",
    "turbo run dev --filter build",
    "pnpm dev",
    "pnpm dev:api",
    "pnpm web dev",
    // Node's own test runner needs no slot.
    "node --test .claude/hooks/shell-rules.test.mjs",
    "pnpm test:hooks",
    "pnpm test:scripts",
    // Lookups.
    "vitest --version",
    "pnpm exec jest -v",
    "pnpm --filter @fitme/mobile exec jest --listTests",
    "pnpm exec ultracite check --help",
    "pnpm exec ultracite --version",
    "pnpm exec ultracite doctor",
    "pnpm test --help",
    "pnpm --help test",
    "turbo --version",
    "turbo ls test",
    "turbo run test --dry=json",
    "pnpm why vitest",
    "pnpm --filter @fitme/core add -D vitest",
    "npm view jest version",
    "command -v vitest",
    // Everything else.
    "pnpm web build",
    "pnpm --filter @fitme/mobile lint",
    "pnpm --dir /abs/fitme/apps/web build",
    "pnpm db test:db",
    "pnpm literal-check",
    "pnpm install",
    "pnpm exec lint-staged",
    "test -f package.json",
    "grep -rn vitest package.json",
    'echo "pnpm test"',
    "git commit -m 'run pnpm test'",
  ]) {
    void test(`allows ${JSON.stringify(command)}`, () => {
      assert.deepEqual(rulesBroken(command), []);
    });
  }

  // The hook can't read package.json's aliases, so it keeps its own list.
  void test("knows every root script standing for a workspace", () => {
    /** @type {{ scripts: Record<string, string> }} */
    const { scripts } = JSON.parse(
      readFileSync(new URL("../../package.json", import.meta.url), "utf-8")
    );

    const aliases = Object.entries(scripts).flatMap(([alias, script]) =>
      WORKSPACE_ALIAS.test(script) ? [alias] : []
    );

    assert.ok(aliases.includes("api"));

    for (const alias of aliases) {
      assert.deepEqual(rulesBroken(`pnpm ${alias} test`), ["check-lock"]);
      assert.deepEqual(rulesBroken(`pnpm ${alias} build`), []);
    }
  });

  void test("shows the wrapped form", () => {
    const [violation] = findShellRuleViolations("pnpm test");

    assert.match(violation.reason, /^AGENTS\.md Git: /u);
    assert.match(violation.reason, /`scripts\/with-check-lock\.sh pnpm /u);
    assert.match(violation.reason, /`pnpm check:local`/u);
  });
});

void describe("commands inside substitutions", () => {
  for (const [command, rules] of [
    ["x=$(cat apps/api/.env)", ["env-file"]],
    ['echo "values: $(grep KEY apps/api/.env)"', ["env-file"]],
    ["echo `cat apps/api/.env`", ["env-file"]],
    ["diff <(cat apps/api/.env) <(cat apps/mcp/.env)", ["env-file"]],
    ['echo "$(sleep 60)"', ["sleep"]],
    ["x=$(echo $(timeout 5 y))", ["timeout"]],
    ["echo '$(cat apps/api/.env)'", []],
    ['echo "<(cat apps/api/.env)"', []],
    ["echo $((1 + 2)) && echo $'it\\'s $(x)'", []],
    ["names=$(cut -d= -f1 apps/api/.env)", []],
    [
      "gh pr create --body \"$(cat <<'EOF'\nNever `cat apps/api/.env` or `infisical export --env=prod`.\nEOF\n)\"",
      [],
    ],
  ]) {
    void test(`${JSON.stringify(command)} breaks ${JSON.stringify(rules)}`, () => {
      assert.deepEqual(rulesBroken(command), rules);
    });
  }
});

void describe("gitleaks scanning a whole worktree or printing secrets", () => {
  for (const command of [
    // Unredacted: gitleaks masks nothing unless asked.
    "gitleaks dir apps/mobile",
    "gitleaks dir apps/mobile --redact=0",
    "gitleaks dir apps/mobile --redact=50",
    "gitleaks git --log-opts='origin/main..HEAD' -v",
    "gitleaks detect --no-git --source apps/arnold",
    // pflag reads `--redact`'s value in base 0, so `0100` is octal 64. Only
    // the bare flag and `--redact=100` are read as masking the whole secret.
    "gitleaks dir apps/mobile --redact=0100 -v",
    "gitleaks dir apps/mobile --redact=0x64 -v",
    "gitleaks dir apps/mobile --redact=1e2 -v",
    "gitleaks dir apps/mobile --redact=no -v",
    // Pointed at the working directory, gitignored `.env*` files included.
    "gitleaks dir --redact",
    "gitleaks dir . --redact",
    "gitleaks dir ./ --redact",
    "gitleaks dir $PWD --redact",
    "gitleaks dir --redact --config .gitleaks.toml",
    "gitleaks detect --no-git --redact",
    "gitleaks detect --no-git --source . --redact",
    // The same directory under another name: gitleaks reads an empty path as
    // `.`, and `./.` and `sub/..` resolve to it.
    "gitleaks dir '' --redact -v",
    "gitleaks dir ./. --redact -v",
    "gitleaks dir apps/.. --redact -v",
    "gitleaks dir .. --redact -v",
    "gitleaks dir / --redact -v",
    "gitleaks detect --no-git --source ./. --redact",
    // A glob is one word here and several arguments to gitleaks, which then
    // scans the working directory.
    "gitleaks dir apps/* --redact",
    "gitleaks dir 'apps/**/*.ts' --redact",
    // More than one path: gitleaks ignores every one of them and scans the
    // working directory, which is how FIT-476 printed the local env files.
    "gitleaks dir packages/i18n/src/catalogs apps/mobile --redact",
    "gitleaks dir packages/i18n/src/catalogs apps/mobile --config .gitleaks.toml --redact -v",
    // The FIT-476 command itself.
    "gitleaks dir packages/i18n/src/catalogs apps/mobile --config .gitleaks.toml -v --redact=0 | grep Secret",
    "pnpm exec gitleaks dir . --redact",
    "npx gitleaks dir . --redact",
    // `--` ends the flags; every word after it is another path.
    "gitleaks dir apps/mobile --redact -- apps/arnold",
    "gitleaks dir --redact -- .",
    "gitleaks dir -- apps/mobile --redact",
    // Words the rule can't read, so what really runs can't be known: a
    // boolean with an explicit value, and a grouped or attached shorthand.
    "gitleaks dir apps/mobile --help --help=false -v",
    "gitleaks dir apps/mobile --help=true",
    "gitleaks dir apps/mobile --help=false --redact",
    "gitleaks dir apps/mobile --help -vh=false --redact",
    "gitleaks dir apps/mobile -h=false -v",
    "gitleaks dir apps/mobile -vv --redact",
    "gitleaks detect --no-git=true --redact",
    "gitleaks detect --no-git=false --redact",
    "gitleaks detect --no-git --source apps/arnold -s. --redact",
    "gitleaks dir apps/mobile -capps/x --redact",
    // An unknown flag or subcommand: gitleaks refuses these itself.
    "gitleaks dir apps/mobile --bogus --redact",
    "gitleaks protect --staged --redact",
    "gitleaks dir apps/mobile --config",
  ]) {
    void test(`refuses ${JSON.stringify(command)}`, () => {
      assert.deepEqual(rulesBroken(command), ["gitleaks"]);
    });
  }

  for (const command of [
    "gitleaks dir apps/mobile --redact",
    "gitleaks dir apps/mobile --redact=100",
    "gitleaks dir apps/arnold/.env.local --redact -v",
    "gitleaks dir packages/i18n/src/catalogs --config .gitleaks.toml --redact -v",
    "gitleaks dir apps/mobile --redact --exit-code 0",
    "gitleaks dir apps/mobile --redact -r - -f json",
    "gitleaks dir /Users/me/fitme/apps/mobile --redact",
    "gitleaks dir apps/mobile/ --redact",
    "gitleaks dir ./apps/mobile --redact",
    "gitleaks dir apps/web/../mobile --redact",
    "gitleaks dir apps/mobile/.. --redact",
    "gitleaks file apps/mobile --redact",
    "gitleaks dir apps/mobile --redact -- ",
    // `--redact` takes no following word, so `apps/mobile` is still the path.
    "gitleaks dir --redact apps/mobile",
    // Git history holds no gitignored env file, so the whole repo is fine.
    "gitleaks git --log-opts='origin/main..HEAD' --redact -v",
    "gitleaks git --pre-commit --staged --redact -v",
    "gitleaks git --redact .",
    "gitleaks detect --redact",
    "gitleaks detect --no-git --source apps/arnold --redact",
    "gitleaks detect --no-git -s apps/arnold --redact",
    "gitleaks stdin --redact",
    "gitleaks dir apps/mobile --help",
    "gitleaks version",
    "gitleaks --version",
    "gitleaks dir --help",
    "gitleaks help dir",
    "gitleaks",
    'echo "gitleaks dir . --redact=0"',
  ]) {
    void test(`allows ${JSON.stringify(command)}`, () => {
      assert.deepEqual(rulesBroken(command), []);
    });
  }

  // The hook knows the project directory, so an absolute path covering it is
  // the whole checkout under another name.
  const PROJECT_DIR = "/Users/me/fitme";

  for (const [command, rules] of [
    ["gitleaks dir /Users/me/fitme --redact", ["gitleaks"]],
    ["gitleaks dir /Users/me/fitme/ --redact", ["gitleaks"]],
    ["gitleaks dir /Users/me/fitme/apps/.. --redact", ["gitleaks"]],
    ["gitleaks dir /Users/me --redact", ["gitleaks"]],
    ["gitleaks dir / --redact", ["gitleaks"]],
    [
      "gitleaks detect --no-git --source /Users/me/fitme --redact",
      ["gitleaks"],
    ],
    ["gitleaks dir /Users/me/fitme/apps/mobile --redact", []],
    ["gitleaks dir /Users/me/fitme-next --redact", []],
    ["gitleaks dir /elsewhere --redact", []],
    ["gitleaks dir apps/mobile --redact", []],
  ]) {
    void test(`${JSON.stringify(command)} under ${PROJECT_DIR} breaks ${JSON.stringify(rules)}`, () => {
      assert.deepEqual(
        rulesBroken(command, { projectDir: PROJECT_DIR }),
        rules
      );
    });
  }

  void test("points at a single path and --redact", () => {
    const [violation] = findShellRuleViolations("gitleaks dir . --redact=0");
    assert.match(violation.reason, REASON);
    assert.match(violation.reason, GITLEAKS_REASON);
  });
});

void describe("git hooks skipped with --no-verify", () => {
  for (const command of [
    "git commit --no-verify -m x",
    "git commit -nm x",
    "git commit -n -m x",
    "git commit -anm x",
    "git commit -q --no-verify -am scratch",
    "git -C apps/mobile commit --no-verify",
    "git -C /tmp/repo -c user.name=me commit --no-verify -m x",
    "git --git-dir=.git --no-pager commit -n",
    "git commit --no-veri -m x",
    "git commit --verify --no-verify -m x",
    "git merge --no-verify origin/main",
    "git am --no-verify 0001.patch",
    "git rebase --no-verify origin/main",
    "pnpm install && git commit --no-verify -m x",
    "env GIT_AUTHOR_NAME=me git commit --no-verify -m x",
    "x=$(git commit --no-verify -m x)",
    "git commit -nm --verify",
    "git commit -mm --no-verify",
    "git commit -mfix-m --no-verify",
    "git commit --no-verify --mess --verify",
    "git am --no-v 0001.patch",
    "git am -n 0001.patch",
    "git am -qn 0001.patch",
    "git --attr-source HEAD commit --no-verify -m x",
    "git -c alias.save=commit save --no-verify -m x",
    "git save --no-verify -m x",
    "git pull --no-verify",
    "git save --verify --no-verify",
  ]) {
    void test(`refuses ${JSON.stringify(command)}`, () => {
      assert.deepEqual(rulesBroken(command), ["no-verify"]);
    });
  }

  for (const command of [
    'git commit -m "mentions --no-verify"',
    "git commit -m --no-verify",
    "git commit -m -n",
    "git commit -mn",
    "git commit -F -n",
    "git commit --message --no-verify",
    "git commit -- --no-verify",
    "git log -n 5",
    "git commit --verify -m x",
    "git commit --no-verify --verify -m x",
    "git push --no-verify",
    "git push origin main --no-verify",
    "git -C apps/mobile push --no-verify",
    "git save -- --no-verify",
    "git save --no-verify --verify",
    "git save -n",
    "git merge -n origin/main",
    "git merge --no-veri origin/main",
    "git rebase -n origin/main",
    "git -c core.hooksPath=-n commit -m x",
    "echo git commit --no-verify",
    "gh pr create --body 'never git commit --no-verify'",
  ]) {
    void test(`allows ${JSON.stringify(command)}`, () => {
      assert.deepEqual(rulesBroken(command), []);
    });
  }

  void test("points at the AGENTS.md rule", () => {
    const [violation] = findShellRuleViolations("git commit -nm x");
    assert.match(violation.reason, /^AGENTS\.md Git: /u);
    assert.match(violation.reason, /secret scan/u);
  });
});
