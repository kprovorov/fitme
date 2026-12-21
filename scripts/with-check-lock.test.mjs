/// <reference types="node" />

import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("with-check-lock.sh", import.meta.url));

/** The variables the wrapper caps a check's fan-out with. */
const CAPS = [
  "FITME_CHECK_WORKERS",
  "GOMAXPROCS",
  "TURBO_CONCURRENCY",
  "VITEST_MAX_WORKERS",
];

/** @param {string} command A command that may not be installed. */
const has = (command) => {
  try {
    execFileSync("sh", ["-c", `command -v ${command}`], { stdio: "ignore" });

    return true;
  } catch {
    return false;
  }
};

/** @param {() => boolean} done @param {string} what */
const waitFor = async (done, what, timeoutMs = 10_000) => {
  const start = Date.now();

  while (!done()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`timed out waiting for ${what}`);
    }

    // oxlint-disable-next-line no-await-in-loop -- Polling a file the child writes.
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
  }
};

/**
 * A wrapper run whose command blocks until its `release` file exists.
 *
 * @typedef {{ child: import("node:child_process").ChildProcess, exited: Promise<number | null>, stderr: () => string }} Run
 */

/** @param {string} backend The lock backend the wrapper uses. */
const sandbox = (backend) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fitme-check-lock-"));
  const lockDir = path.join(dir, "locks");

  /**
   * @param {string[]} command The command the wrapper runs.
   * @param {Record<string, string>} [env] Environment overrides.
   * @returns {Run} The running wrapper.
   */
  const run = (command, env = {}) => {
    const child = spawn(SCRIPT, command, {
      cwd: dir,
      env: {
        ...process.env,
        FITME_CHECK_LOCK_BACKEND: backend,
        FITME_CHECK_LOCK_DIR: lockDir,
        FITME_CHECK_LOCK_HELD: "",
        FITME_CHECK_SLOTS: "1",
        // These tests may run wrapped themselves: start from no caps.
        ...Object.fromEntries(CAPS.map((name) => [name, ""])),
        ...env,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stderr = "";

    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.stdout.resume();

    return {
      child,
      exited: new Promise((resolve) => {
        child.on("exit", (code) => {
          resolve(code);
        });
      }),
      stderr: () => stderr,
    };
  };

  // Marks `name` started, then holds its slot until `release-<name>` exists.
  /** @param {string} name The check's marker name. */
  const holding = (name) => [
    "sh",
    "-c",
    `touch started-${name}; while [ ! -f release-${name} ]; do sleep 0.05; done`,
  ];

  /** @param {string} name The check's marker name. */
  const started = (name) => fs.existsSync(path.join(dir, `started-${name}`));

  /** @param {string} name The check's marker name. */
  const release = (name) => {
    fs.writeFileSync(path.join(dir, `release-${name}`), "");
  };

  return { dir, holding, lockDir, release, run, started };
};

// macOS has no flock(1), so CI on Linux is where the flock backend runs.
const backends = ["flock", "perl"].filter(has);

for (const backend of backends) {
  void describe(`with the ${backend} backend`, () => {
    void test("runs the command and exits with its code", async () => {
      const { run } = sandbox(backend);
      const result = run(["sh", "-c", "exit 3"]);

      assert.equal(await result.exited, 3);
      assert.equal(result.stderr(), "");
    });

    void test("a second check waits for the first, saying so", async () => {
      const { holding, release, run, started } = sandbox(backend);
      const first = run(holding("a"));

      await waitFor(() => started("a"), "the first check to start");

      const second = run(["sh", "-c", "touch started-b"]);

      await waitFor(
        () => second.stderr().includes("waiting for the lock"),
        "the second check to wait"
      );
      assert.equal(started("b"), false);

      release("a");

      assert.equal(await first.exited, 0);
      assert.equal(await second.exited, 0);
      assert.equal(started("b"), true);
      assert.match(second.stderr(), /got the lock after \d+s/u);
    });

    void test("FITME_CHECK_SLOTS checks run at once, the next one waits", async () => {
      const { holding, release, run, started } = sandbox(backend);
      const env = { FITME_CHECK_SLOTS: "2" };
      const first = run(holding("a"), env);
      const second = run(holding("b"), env);

      await waitFor(() => started("a") && started("b"), "two checks to start");

      const third = run(["sh", "-c", "touch started-c"], env);

      await waitFor(
        () => third.stderr().includes("waiting for the lock"),
        "the third check to wait"
      );
      assert.equal(started("c"), false);

      release("b");

      assert.equal(await third.exited, 0);
      assert.equal(started("c"), true);

      release("a");
      await Promise.all([first.exited, second.exited]);
      assert.equal(first.stderr(), "");
      assert.equal(second.stderr(), "");
    });

    void test("frees the slot when the command fails", async () => {
      const { run } = sandbox(backend);

      assert.equal(await run(["sh", "-c", "exit 1"]).exited, 1);

      const next = run(["true"]);

      assert.equal(await next.exited, 0);
      assert.equal(next.stderr(), "");
    });

    void test("frees the slot when the wrapper is killed", async () => {
      const { holding, release, run, started } = sandbox(backend);
      const first = run(holding("a"));

      await waitFor(() => started("a"), "the first check to start");
      first.child.kill("SIGKILL");
      await first.exited;

      try {
        const next = run(["sh", "-c", "touch started-b"]);

        assert.equal(await next.exited, 0);
        assert.equal(started("b"), true);
      } finally {
        // The killed wrapper's command is still running: let it end.
        release("a");
      }
    });

    for (const [signal, code] of /** @type {const} */ ([
      ["SIGTERM", 143],
      ["SIGINT", 130],
      ["SIGHUP", 129],
    ])) {
      void test(`a wrapper sent ${signal} stops its command and frees the slot`, async () => {
        const { holding, run, started } = sandbox(backend);
        // Never released: only stopping the command lets the wrapper exit.
        const first = run(holding("a"));

        await waitFor(() => started("a"), "the first check to start");
        first.child.kill(signal);

        assert.equal(await first.exited, code);

        const next = run(["true"]);

        assert.equal(await next.exited, 0);
        assert.equal(next.stderr(), "");
      });
    }

    void test("a check run inside another runs at once", async () => {
      const { holding, release, run, started } = sandbox(backend);
      const first = run(holding("a"));

      await waitFor(() => started("a"), "the first check to start");

      try {
        const nested = run(["true"], { FITME_CHECK_LOCK_HELD: "1" });

        assert.equal(await nested.exited, 0);
        assert.equal(nested.stderr(), "");
      } finally {
        release("a");
        await first.exited;
      }
    });
  });
}

void test("runs without a lock when the slot directory can't be made", async () => {
  const { dir, run } = sandbox(backends[0]);
  const blocker = path.join(dir, "not-a-dir");

  fs.writeFileSync(blocker, "");

  const result = run(["sh", "-c", "exit 4"], {
    FITME_CHECK_LOCK_DIR: path.join(blocker, "locks"),
  });

  assert.equal(await result.exited, 4);
  assert.match(result.stderr(), /running without a lock/u);
});

void test("refuses a slot count that isn't a positive whole number", async () => {
  const { run } = sandbox(backends[0]);
  const result = run(["true"], { FITME_CHECK_SLOTS: "0" });

  assert.equal(await result.exited, 2);
  assert.match(result.stderr(), /FITME_CHECK_SLOTS/u);
});

/**
 * The caps the wrapped command sees, in `CAPS`' order.
 *
 * @param {Record<string, string>} env Environment overrides.
 */
const capsSeen = async (env) => {
  const { dir, run } = sandbox(backends[0]);
  const values = CAPS.map((name) => `$${name}`).join(" ");
  const result = run(["sh", "-c", `echo ${values} > caps`], env);

  assert.equal(await result.exited, 0);

  return fs.readFileSync(path.join(dir, "caps"), "utf-8").trim();
};

void test("a check runs two turbo tasks at a time, on two workers", async () => {
  assert.equal(await capsSeen({}), "2 2 2 2");
});

void test("FITME_CHECK_WORKERS sets every tool's workers", async () => {
  assert.equal(await capsSeen({ FITME_CHECK_WORKERS: "3" }), "3 3 2 3");
});

void test("a cap that's already set is kept", async () => {
  assert.equal(
    await capsSeen({ GOMAXPROCS: "4", TURBO_CONCURRENCY: "1" }),
    "2 4 1 2"
  );
});

void test("a check without a lock is capped too", async () => {
  const { dir, lockDir, run } = sandbox(backends[0]);

  fs.writeFileSync(lockDir, "");

  const result = run(["sh", "-c", "echo $TURBO_CONCURRENCY > caps"]);

  assert.equal(await result.exited, 0);
  assert.match(result.stderr(), /running without a lock/u);
  assert.equal(fs.readFileSync(path.join(dir, "caps"), "utf-8").trim(), "2");
});

// Turbo's strict mode drops any variable turbo.json doesn't name, so a cap
// missing there would silently do nothing in a turbo run.
void test("turbo.json passes each tool's cap on to its task", () => {
  const text = fs.readFileSync(
    new URL("../turbo.json", import.meta.url),
    "utf-8"
  );

  const { tasks } = JSON.parse(text.replaceAll(/^\s*\/\/.*$/gmu, ""));

  assert.ok(tasks.typecheck.passThroughEnv.includes("GOMAXPROCS"));
  assert.ok(tasks.test.passThroughEnv.includes("VITEST_MAX_WORKERS"));
  assert.ok(tasks.test.passThroughEnv.includes("FITME_CHECK_WORKERS"));
});

void test("refuses a worker count that isn't a positive whole number", async () => {
  const { run } = sandbox(backends[0]);
  const result = run(["true"], { FITME_CHECK_WORKERS: "all" });

  assert.equal(await result.exited, 2);
  assert.match(result.stderr(), /FITME_CHECK_WORKERS/u);
});

void test("refuses to run without a command", async () => {
  const { run } = sandbox(backends[0]);
  const result = run([]);

  assert.equal(await result.exited, 2);
  assert.match(result.stderr(), /Usage/u);
});

void test("the default slot directory is outside the checkout and $TMPDIR", () => {
  const source = fs.readFileSync(SCRIPT, "utf-8");

  assert.match(
    source,
    /lock_dir="\$\{FITME_CHECK_LOCK_DIR:-\$\{XDG_RUNTIME_DIR:-\/tmp\}\/fitme-check-locks-\$\(id -u\)\}"/u
  );
});
