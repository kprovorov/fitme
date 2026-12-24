/// <reference types="node" />
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(
  new URL("marketing-dispatch.mjs", import.meta.url)
);

const SELECTION = fileURLToPath(
  new URL("../marketing/screenshots/selection.json", import.meta.url)
);

const PLAN = fileURLToPath(
  new URL("marketing-screenshots.mjs", import.meta.url)
);

const MAIN = "refs/heads/main";

/** @type {string[]} */
const tempDirs = [];

after(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { force: true, recursive: true });
  }
});

/**
 * The full collection's Bare and Framed paths, from the real run plan.
 * @returns {string[]} Every path.
 */
const collectionPaths = () => {
  const result = spawnSync(process.execPath, [PLAN, "plan"], {
    encoding: "utf-8",
  });

  assert.equal(result.status, 0, result.stderr);

  /** @type {{captures: {bare: string, framed: string}[]}} */
  const plan = JSON.parse(result.stdout);

  return plan.captures.flatMap(({ bare, framed }) => [bare, framed]);
};

/**
 * A git checkout tracking the given screenshots, with the real selection.
 * @param {string[]} images Tracked paths under marketing/screenshots.
 * @returns {string} The checkout.
 */
const checkout = (images) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "marketing-dispatch-"));
  tempDirs.push(dir);

  const screenshots = path.join(dir, "marketing", "screenshots");
  fs.mkdirSync(screenshots, { recursive: true });
  fs.copyFileSync(SELECTION, path.join(screenshots, "selection.json"));

  for (const image of images) {
    fs.mkdirSync(path.join(dir, path.dirname(image)), { recursive: true });
    fs.writeFileSync(path.join(dir, image), "");
  }

  const git = (/** @type {string[]} */ ...args) => {
    const result = spawnSync("git", ["-C", dir, ...args], {
      encoding: "utf-8",
    });

    assert.equal(result.status, 0, result.stderr);
  };

  git("init", "-q");
  git("add", "-A");

  return dir;
};

/** The November collection's layout: files no Scene of the collection has. */
const NOVEMBER = [
  "marketing/screenshots/iphone/en-US/next-workout.png",
  "marketing/screenshots/framed/en-US/next-workout.png",
];

/**
 * @param {string[]} args Arguments.
 * @returns {import("node:child_process").SpawnSyncReturns<string>} The run.
 */
const run = (args) =>
  spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf-8" });

/**
 * @param {string} stdout The printed lines.
 * @returns {Record<string, string>} The outputs, by key.
 */
const outputs = (stdout) =>
  Object.fromEntries(
    stdout
      .trim()
      .split("\n")
      .map((line) => {
        const at = line.indexOf("=");

        return [line.slice(0, at), line.slice(at + 1)];
      })
  );

void describe("the ref", () => {
  void test("refuses every ref but main's, before reading the selection", () => {
    const root = checkout(collectionPaths());

    for (const ref of [
      "refs/heads/feature",
      "refs/heads/main-copy",
      "refs/tags/v1.0.0",
      "refs/pull/1/merge",
      "main",
      "",
    ]) {
      // An unknown Scene too: the ref is refused first, alone.
      const result = run(["--ref", ref, "--root", root, "--scenes", "nope"]);

      assert.equal(result.status, 1, ref);
      assert.equal(result.stdout, "");
      assert.equal(
        result.stderr.trim(),
        `refusing ${JSON.stringify(ref)}: Generate marketing screenshots runs on main only (refs/heads/main)`
      );
    }
  });

  void test("answers its usage without a ref", () => {
    const result = run(["--scenes", "library"]);

    assert.equal(result.status, 2);
    assert.match(result.stderr, /^Usage:/u);
  });
});

void describe("the selection", () => {
  void test("refuses an unknown, repeated or misspelled selector", () => {
    const root = checkout(collectionPaths());

    for (const [args, problem] of [
      [["--scenes", "library,nope"], /unknown Scene "nope"/u],
      [["--languages", "en,en"], /--languages/u],
      [["--languages", "en-US"], /--languages/u],
      [["--scenes", "library,"], /--scenes/u],
    ]) {
      const result = run(["--ref", MAIN, "--root", root, ...args]);

      assert.equal(result.status, 1, args.join(" "));
      assert.equal(result.stdout, "");
      assert.match(result.stderr, problem);
    }
  });

  void test("resolves all to every Scene and App language", () => {
    const root = checkout(NOVEMBER);

    const result = run([
      "--ref",
      MAIN,
      "--root",
      root,
      "--scenes",
      "all",
      "--languages",
      "all",
    ]);

    assert.equal(result.status, 0, result.stderr);

    const printed = outputs(result.stdout);
    assert.equal(printed.complete, "true");
    assert.equal(printed.pairs, "150");
    assert.deepEqual(JSON.parse(printed.matrix), printed.languages.split(","));
    assert.equal(printed.replacement, "true");
  });

  void test("resolves blank filters to every Scene and App language", () => {
    const root = checkout(NOVEMBER);

    const result = run([
      "--ref",
      MAIN,
      "--root",
      root,
      "--scenes",
      "",
      "--languages",
      " ",
    ]);

    assert.equal(result.status, 0, result.stderr);

    const printed = outputs(result.stdout);
    assert.equal(printed.complete, "true");
    assert.equal(printed.pairs, "150");
    assert.equal(printed.scenes?.split(",").length, 10);
    assert.equal(printed.languages?.split(",").length, 15);
  });
});

void describe("the first complete replacement", () => {
  void test("takes only a complete run while the November captures are there", () => {
    const root = checkout(NOVEMBER);

    for (const args of [
      ["--scenes", "library"],
      ["--languages", "uk"],
      ["--scenes", "library", "--languages", "uk"],
    ]) {
      const result = run(["--ref", MAIN, "--root", root, ...args]);

      assert.equal(result.status, 1, args.join(" "));
      assert.match(
        result.stderr,
        /doesn't hold the complete collection yet: the first run replaces it/u
      );
    }

    const full = run(["--ref", MAIN, "--root", root]);
    assert.equal(full.status, 0, full.stderr);
    assert.equal(outputs(full.stdout).replacement, "true");
  });

  void test("takes only a complete run while part of the collection is missing", () => {
    const root = checkout(collectionPaths().slice(2));
    const result = run(["--ref", MAIN, "--root", root, "--scenes", "library"]);

    assert.equal(result.status, 1);
  });

  void test("takes a new Scene's own first run, in every App language", () => {
    // The collection as it was before the Scene joined the selection.
    const root = checkout(
      collectionPaths().filter((file) => !file.endsWith("/library.png"))
    );

    const added = run(["--ref", MAIN, "--root", root, "--scenes", "library"]);

    assert.equal(added.status, 0, added.stderr);
    assert.equal(outputs(added.stdout).pairs, "15");
    assert.equal(outputs(added.stdout).replacement, "false");

    // One that leaves some of it missing, or another Scene's, isn't it.
    for (const args of [
      ["--scenes", "library", "--languages", "uk"],
      ["--scenes", "plan-detail"],
    ]) {
      const result = run(["--ref", MAIN, "--root", root, ...args]);

      assert.equal(result.status, 1, args.join(" "));
      assert.match(result.stderr, /every pair the collection is missing/u);
    }
  });

  void test("takes a filtered run once the checkout holds the collection", () => {
    const root = checkout(collectionPaths());

    const result = run([
      "--ref",
      MAIN,
      "--root",
      root,
      "--scenes",
      "arnold-warmup,library",
      "--languages",
      "uk,en",
    ]);

    assert.equal(result.status, 0, result.stderr);
    const single = run(["--ref", MAIN, "--root", root, "--languages", "pt-PT"]);
    assert.equal(single.status, 0, single.stderr);
    assert.deepEqual(JSON.parse(outputs(single.stdout).matrix), ["pt-PT"]);
    // In the plan's order, whatever order they were asked in.
    assert.deepEqual(outputs(result.stdout), {
      complete: "false",
      languages: "en,uk",
      matrix: '["en","uk"]',
      pairs: "4",
      replacement: "false",
      scenes: "arnold-warmup,library",
    });
  });
});
