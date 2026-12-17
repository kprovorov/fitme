/// <reference types="node" />

// What the Generate marketing screenshots workflow promises, read from the
// workflow file itself (Node built-ins only, so no YAML parser: the checks
// read its jobs and steps by their indentation, which the file keeps).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const WORKFLOW = fs.readFileSync(
  fileURLToPath(
    new URL("../.github/workflows/marketing-screenshots.yml", import.meta.url)
  ),
  "utf-8"
);

/** Comments say what the workflow does; only its YAML is checked. */
const LINES = WORKFLOW.split("\n").filter(
  (line) => !line.trimStart().startsWith("#")
);

const PLAN = fileURLToPath(
  new URL("marketing-screenshots.mjs", import.meta.url)
);

const JOB = /^ {2}(?<name>[a-z-]+):$/u;
const INPUT = /^ {6}(?<name>[a-z-]+):$/u;
const OPTION = /^ {10}- (?<value>\S+)$/u;
const STEP = /^ {6}- /u;
const STEP_NAME = /^ {6}- name: (?<name>.+)$/u;
const MAIN_ONLY = "if: github.ref == 'refs/heads/main'";

/**
 * The text of each job, by name.
 * @returns {Map<string, string[]>} Its lines.
 */
const jobs = () => {
  const start = LINES.indexOf("jobs:");
  /** @type {Map<string, string[]>} */
  const found = new Map();
  /** @type {string[] | undefined} */
  let current;

  for (const line of LINES.slice(start + 1)) {
    const name = JOB.exec(line)?.groups?.name;

    if (name === undefined) {
      current?.push(line);
    } else {
      current = [];
      found.set(name, current);
    }
  }

  return found;
};

/**
 * A job's steps, each its lines, named by `name:` (or its first line).
 * @param {string[]} job The job's lines.
 * @returns {{lines: string[], name: string}[]} Its steps, in order.
 */
const stepsOf = (job) => {
  /** @type {{lines: string[], name: string}[]} */
  const steps = [];

  for (const line of job) {
    if (STEP.test(line)) {
      steps.push({
        lines: [line],
        name: STEP_NAME.exec(line)?.groups?.name ?? line.trim(),
      });
    } else {
      steps.at(-1)?.lines.push(line);
    }
  }

  return steps;
};

/**
 * The job's own settings: its lines before its steps.
 * @param {string[]} job The job's lines.
 * @returns {string[]} Them.
 */
const settingsOf = (job) => job.slice(0, job.indexOf("    steps:"));

const JOBS = jobs();

/**
 * A choice input's default and options.
 * @param {string} name The input's name.
 * @returns {{default: string | undefined, options: string[]}} Them.
 */
const input = (name) => {
  const start = LINES.indexOf("    inputs:");
  /** @type {{default: string | undefined, options: string[]}} */
  const found = { default: undefined, options: [] };
  let inside = false;

  for (const line of LINES.slice(start + 1)) {
    if (!line.startsWith("      ")) {
      break;
    }

    const other = INPUT.exec(line)?.groups?.name;

    if (other !== undefined) {
      inside = other === name;
    } else if (inside) {
      const option = OPTION.exec(line)?.groups?.value;

      if (option !== undefined) {
        found.options.push(option);
      }

      if (line.startsWith("        default: ")) {
        found.default = line.slice("        default: ".length);
      }

      if (line.startsWith("        type: ")) {
        assert.equal(line.trim(), "type: choice", name);
      }
    }
  }

  assert.ok(found.options.length > 0, `no choice input ${name}`);

  return found;
};

/**
 * @param {string} name A job's name.
 * @returns {string[]} Its lines.
 */
const job = (name) => {
  const lines = JOBS.get(name);
  assert.ok(lines, `no job ${name}`);

  return lines;
};

void describe("the trigger", () => {
  void test("is a manual dispatch only", () => {
    const on = LINES.slice(
      LINES.indexOf("on:") + 1,
      LINES.findIndex((line) => line.startsWith("permissions:"))
    ).filter((line) => /^ {2}\S/u.test(line));

    assert.deepEqual(on, ["  workflow_dispatch:"]);
  });

  void test("offers all and each Scene and App language of the run plan, all by default", () => {
    const result = spawnSync(process.execPath, [PLAN, "plan"], {
      encoding: "utf-8",
    });

    assert.equal(result.status, 0, result.stderr);

    /** @type {{languages: {appLanguage: string}[], scenes: {id: string}[]}} */
    const plan = JSON.parse(result.stdout);

    assert.deepEqual(input("scenes"), {
      default: "all",
      options: ["all", ...plan.scenes.map(({ id }) => id)],
    });
    assert.deepEqual(input("languages"), {
      default: "all",
      options: ["all", ...plan.languages.map(({ appLanguage }) => appLanguage)],
    });
  });

  void test("passes its inputs to steps through the environment only", () => {
    for (const line of LINES.filter((text) => text.includes("inputs."))) {
      assert.match(line, /^ +[A-Z_]+: \$\{\{ inputs\.[a-z]+ \}\}$/u, line);
    }
  });
});

void describe("main only", () => {
  void test("the guard refuses another ref before its checkout", () => {
    const [first] = stepsOf(job("guard"));

    assert.equal(first?.name, "Refuse any ref but main");
    assert.ok(first?.lines.some((line) => line.includes("refs/heads/main")));
  });

  void test("every job reaching the environment needs the guard and runs on main only", () => {
    for (const [name, lines] of JOBS) {
      const settings = settingsOf(lines);

      if (settings.includes("    environment: marketing-screenshots")) {
        assert.ok(settings.includes(`    ${MAIN_ONLY}`), name);
        assert.ok(
          settings.some(
            (line) => line.startsWith("    needs:") && line.includes("guard")
          ),
          name
        );
      }
    }

    assert.ok(
      !settingsOf(job("guard")).some((line) => line.includes("environment"))
    );
  });
});

void describe("private inputs", () => {
  /**
   * Where a secret is named: job and step.
   * @param {string} secret Its name.
   * @returns {string[]} `<job>: <step>` for each.
   */
  const usesOf = (secret) =>
    [...JOBS].flatMap(([name, lines]) => [
      ...settingsOf(lines)
        .filter((line) => line.includes(`secrets.${secret}`))
        .map(() => `${name}: (job)`),
      ...stepsOf(lines)
        .filter((step) =>
          step.lines.some((line) => line.includes(`secrets.${secret}`))
        )
        .map((step) => `${name}: ${step.name}`),
    ]);

  void test("the Library token reaches the step fetching the Library alone", () => {
    assert.deepEqual(usesOf("SCREENSHOTS_LIBRARY_TOKEN"), [
      "capture: Fetch the pinned Library",
    ]);
  });

  void test("the athlete's email reaches the capture and the staging's check alone", () => {
    assert.deepEqual(usesOf("SCREENSHOTS_USER_EMAIL"), [
      "capture: Capture the screenshots",
      "deliver: Stage the run",
    ]);
  });

  void test("names no other secret", () => {
    const secrets = new Set(
      [...WORKFLOW.matchAll(/secrets\.(?<name>[A-Z_]+)/gu)].map(
        (match) => match.groups?.name
      )
    );

    assert.deepEqual(
      [...secrets].toSorted((a = "", b = "") => a.localeCompare(b)),
      ["SCREENSHOTS_LIBRARY_TOKEN", "SCREENSHOTS_USER_EMAIL"]
    );
  });

  void test("caches only packages and uploads only the app and screenshot runs", () => {
    assert.ok(!WORKFLOW.includes("actions/cache"));

    const caches = LINES.filter((line) => line.trim().startsWith("cache:"));
    assert.deepEqual(
      caches.map((line) => line.trim()),
      ['cache: "pnpm"', 'cache: "pnpm"']
    );

    const uploads = [...JOBS].flatMap(([name, lines]) =>
      stepsOf(lines)
        .filter((step) =>
          step.lines.some((line) => line.includes("actions/upload-artifact"))
        )
        .map(({ lines: upload }) => {
          assert.ok(upload.includes("          overwrite: true"));

          return [
            name,
            ...upload
              .map((line) => line.trim())
              .filter((line) => line.startsWith("path:")),
          ];
        })
    );

    assert.deepEqual(uploads, [
      ["build", "path: ${{ runner.temp }}/capture-app.tar"],
      ["capture", "path: ${{ runner.temp }}/marketing/run/"],
      ["deliver", "path: ${{ runner.temp }}/marketing/run/"],
    ]);
  });

  void test("the checkout's credentials stay out of the jobs that read private inputs", () => {
    for (const name of ["guard", "build", "capture"]) {
      const checkout = stepsOf(job(name)).find((step) =>
        step.name.includes("actions/checkout")
      );

      assert.ok(
        checkout?.lines.includes("          persist-credentials: false"),
        name
      );
    }
  });
});

void describe("the commit", () => {
  void test("every checkout is the dispatch commit", () => {
    for (const [name, lines] of JOBS) {
      const checkouts = stepsOf(lines).filter((step) =>
        step.name.includes("actions/checkout")
      );

      for (const checkout of checkouts) {
        assert.ok(
          checkout.lines.includes("          ref: ${{ github.sha }}"),
          name
        );
      }
    }
  });
});

void describe("delivery", () => {
  void test("keeps the staged replacement on current main but refuses a concurrent collection change", (t) => {
    const steps = stepsOf(job("deliver"));

    const prepare = steps.find(
      (step) => step.name === "Prepare the review branch"
    );

    assert.ok(prepare);
    assert.ok(
      prepare.lines.includes(
        "        if: steps.stage.outputs.changed == 'true'"
      )
    );
    const stage = steps.findIndex((step) => step.name === "Stage the run");
    assert.ok(stage !== -1 && stage < steps.indexOf(prepare));
    assert.ok(
      steps.indexOf(prepare) <
        steps.findIndex((step) => step.name === "Open the review pull request")
    );

    const script = prepare.lines
      .slice(prepare.lines.indexOf("        run: |") + 1)
      .join("\n");

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "marketing-review-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const remote = path.join(dir, "remote");
    const runner = path.join(dir, "runner");

    const git = (
      /** @type {string} */ cwd,
      /** @type {string[]} */ ...args
    ) => {
      const result = spawnSync("git", args, { cwd, encoding: "utf-8" });
      assert.equal(result.status, 0, result.stderr);

      return result.stdout.trim();
    };

    const workflow = ".github/workflows/unit-tests.yml";
    const record = "marketing/screenshots/collection.json";

    const commit = () =>
      git(
        remote,
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.com",
        "commit",
        "--no-gpg-sign",
        "-qam",
        "update"
      );

    git(dir, "init", "-q", "-b", "main", remote);
    fs.mkdirSync(path.dirname(path.join(remote, workflow)), {
      recursive: true,
    });
    fs.mkdirSync(path.dirname(path.join(remote, record)), { recursive: true });
    fs.writeFileSync(path.join(remote, workflow), "original");
    fs.writeFileSync(path.join(remote, record), "previous");
    git(remote, "add", ".");
    commit();
    git(dir, "clone", "-q", "--no-local", "--depth=1", remote, runner);
    const dispatch = git(runner, "rev-parse", "HEAD");
    git(runner, "switch", "--detach", dispatch);
    fs.writeFileSync(path.join(runner, record), "captured");
    git(runner, "add", record);

    const run = (/** @type {string} */ runId) =>
      spawnSync("bash", ["-e", "-c", script], {
        cwd: runner,
        encoding: "utf-8",
        env: { ...process.env, GITHUB_RUN_ID: runId, GITHUB_SHA: dispatch },
      });

    fs.writeFileSync(path.join(remote, workflow), "updated");
    commit();
    const ready = run("123");
    assert.equal(ready.status, 0, ready.stderr);
    assert.equal(
      git(runner, "rev-parse", "HEAD"),
      git(remote, "rev-parse", "main")
    );
    assert.equal(
      git(runner, "branch", "--show-current"),
      "marketing-screenshots/run-123"
    );
    assert.equal(git(runner, "diff", "--cached", "--name-only"), record);
    assert.equal(git(runner, "show", `:${record}`), "captured");

    git(runner, "switch", "--detach", dispatch);
    fs.writeFileSync(path.join(remote, record), "newer capture");
    commit();
    const stale = run("124");
    assert.equal(stale.status, 1);
    assert.match(stale.stdout, /collection or selection changed/u);
    assert.equal(git(runner, "rev-parse", "HEAD"), dispatch);
  });

  void test("only the delivery job can write, and the workflow reads by default", () => {
    assert.ok(WORKFLOW.includes("permissions:\n  contents: read\n"));

    for (const [name, lines] of JOBS) {
      const writes = settingsOf(lines).filter((line) =>
        line.trim().endsWith(": write")
      );

      assert.deepEqual(
        writes.map((line) => line.trim()),
        name === "deliver" ? ["contents: write", "pull-requests: write"] : [],
        name
      );
    }
  });

  void test("runs only after every pair was captured", () => {
    const settings = settingsOf(job("deliver"));

    assert.ok(settings.includes("    needs: [guard, capture]"));
    // No always() or failure(): a failed capture skips delivery.
    assert.ok(!settings.some((line) => /always\(\)|failure\(\)/u.test(line)));
  });

  void test("opens a pull request only when an image changed", () => {
    const steps = stepsOf(job("deliver"));

    const open = steps.find(
      (step) => step.name === "Open the review pull request"
    );

    assert.ok(
      open?.lines.includes("        if: steps.stage.outputs.changed == 'true'")
    );
    assert.equal(
      steps.filter((step) =>
        step.lines.some((line) => line.includes("gh pr create"))
      ).length,
      1
    );
  });

  void test("never approves, merges or publishes", () => {
    for (const forbidden of [
      "gh pr merge",
      "--approve",
      "gh pr review",
      "metadata:push",
      "apps/site/public",
      "app-store-screenshots.mjs prepare",
    ]) {
      assert.ok(!WORKFLOW.includes(forbidden), forbidden);
    }
  });
});

void describe("the device", () => {
  void test("finishes installation before boot and warms up the selected language before capture", () => {
    const steps = stepsOf(job("capture")).map((step) => step.name);
    const start = steps.indexOf("Start the capture simulator");
    const install = steps.indexOf("Install dependencies");
    const ready = steps.indexOf("Wait for the capture simulator");
    const warm = steps.indexOf("Prepare the language and warm up Maestro");
    assert.ok(install !== -1 && install < start && start < ready);
    assert.ok(ready < warm && warm < steps.indexOf("Capture the screenshots"));

    const preparation = stepsOf(job("capture"))[warm]?.lines.join("\n") ?? "";
    assert.ok(preparation.includes(".languages[0].folder"));

    const locale = preparation.indexOf(
      'prepare-language.ts "$CAPTURE_UDID" "$folder"'
    );

    const driver = preparation.indexOf(
      'maestro --device "$CAPTURE_UDID" hierarchy'
    );

    assert.ok(locale !== -1 && locale < driver);
  });

  void test("runs on the Xcode 27.2 image and checks the iPhone 18 Pro on iOS 27.2", () => {
    const capture = job("capture");

    assert.ok(settingsOf(capture).includes("    runs-on: xcode-27"));
    assert.ok(
      capture.some((line) => line.includes("/Applications/Xcode_27.2.app"))
    );
    assert.ok(
      capture.some((line) =>
        line.includes("com.apple.CoreSimulator.SimRuntime.iOS-27-2")
      )
    );
    assert.ok(
      capture.some((line) =>
        line.includes("com.apple.CoreSimulator.SimDeviceType.iPhone-18-Pro")
      )
    );
  });

  void test("builds the keyless simulator app once after checking production bundles", () => {
    const build = job("build");
    const names = stepsOf(build).map((step) => step.name);

    const check = names.indexOf(
      "Check production builds exclude the capture modules"
    );

    assert.ok(check !== -1 && check < names.indexOf("Build the capture app"));
    assert.ok(
      !build.some(
        (line) => line.includes("environment:") || line.includes("secrets.")
      )
    );
    assert.ok(
      build.some(
        (line) => line.includes("tar -cf") && line.endsWith(" FitmeCapture.app")
      )
    );
    assert.equal(WORKFLOW.split("apps/mobile/capture/build.sh").length - 1, 1);
    assert.ok(job("capture").some((line) => line.includes("CAPTURE_APP=")));
  });
});

void describe("parallel language jobs", () => {
  void test("uses each guarded language for its private snapshot and its live capture", () => {
    const capture = job("capture");
    const settings = settingsOf(capture);
    assert.ok(settings.includes("    needs: [guard, build]"));
    assert.ok(settings.includes("      fail-fast: false"));
    assert.ok(
      settings.includes(
        "        language: ${{ fromJSON(needs.guard.outputs.matrix) }}"
      )
    );
    const steps = stepsOf(capture);

    for (const name of ["Plan the run", "Capture the screenshots"]) {
      const step = steps.find((item) => item.name === name);
      assert.ok(
        step?.lines.includes("          LANGUAGES: ${{ matrix.language }}")
      );
      assert.ok(
        step.lines.some((line) => line.includes('--languages "$LANGUAGES"'))
      );
    }

    assert.ok(capture.includes('          MARKETING_PROGRESS: "1"'));
    const upload = steps.find((step) => step.name === "Upload the run");
    assert.ok(upload?.lines.includes("        if: always()"));
    assert.ok(
      upload.lines.includes(
        "          name: marketing-language-${{ matrix.language }}"
      )
    );
  });

  void test("combines only the language artifacts against the full dispatch before staging", () => {
    const deliver = job("deliver");
    assert.ok(deliver.includes("          pattern: marketing-language-*"));
    const steps = stepsOf(deliver);

    const combine = steps.findIndex((step) =>
      step.lines.some((line) =>
        line.includes("marketing-screenshots.mjs combine")
      )
    );

    assert.ok(
      combine !== -1 &&
        combine < steps.findIndex((step) => step.name === "Stage the run")
    );
    assert.ok(
      steps[combine]?.lines.includes(
        "          LANGUAGES: ${{ needs.guard.outputs.languages }}"
      )
    );
    assert.ok(
      steps[combine]?.lines.includes(
        "          SCENES: ${{ needs.guard.outputs.scenes }}"
      )
    );
  });
});
