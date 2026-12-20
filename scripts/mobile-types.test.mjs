/// <reference types="node" />

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  EXPO_ENV,
  ROUTER_TYPES,
  UNIWIND_TYPES,
  writeMobileTypes,
  writeTypedRoutes,
} from "./mobile-types.mjs";

const tempMobileDir = () =>
  fs.mkdtempSync(path.join(os.tmpdir(), "fitme-mobile-types-"));

void test("writes both declaration files into an empty app directory", () => {
  const dir = tempMobileDir();

  assert.deepEqual(writeMobileTypes(dir).toSorted(), [
    "expo-env.d.ts",
    "uniwind-types.d.ts",
  ]);
  assert.equal(
    fs.readFileSync(path.join(dir, "expo-env.d.ts"), "utf-8"),
    EXPO_ENV
  );
  assert.equal(
    fs.readFileSync(path.join(dir, "uniwind-types.d.ts"), "utf-8"),
    UNIWIND_TYPES
  );
});

void test("leaves a file Metro already wrote alone", () => {
  const dir = tempMobileDir();
  fs.writeFileSync(path.join(dir, "uniwind-types.d.ts"), "metro's own\n");

  assert.deepEqual(writeMobileTypes(dir), ["expo-env.d.ts"]);
  assert.equal(
    fs.readFileSync(path.join(dir, "uniwind-types.d.ts"), "utf-8"),
    "metro's own\n"
  );
  assert.deepEqual(writeMobileTypes(dir), []);
});

/**
 * An app directory whose router.d.ts an earlier run wrote, an hour ago.
 */
const mobileDirWithRoutes = () => {
  const dir = tempMobileDir();
  const file = path.join(dir, ROUTER_TYPES);
  const anHourAgo = new Date(Date.now() - 3_600_000);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "old routes\n");
  fs.utimesSync(file, anHourAgo, anHourAgo);

  return { dir, file };
};

void test("writes the typed routes into a fresh checkout", () => {
  const dir = tempMobileDir();

  writeTypedRoutes(dir, (mobileDir) => {
    const file = path.join(mobileDir, ROUTER_TYPES);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "routes\n");
  });

  assert.equal(
    fs.readFileSync(path.join(dir, ROUTER_TYPES), "utf-8"),
    "routes\n"
  );
});

void test("writes the typed routes again over an earlier run's", () => {
  const { dir, file } = mobileDirWithRoutes();

  writeTypedRoutes(dir, () => fs.writeFileSync(file, "new routes\n"));

  assert.equal(fs.readFileSync(file, "utf-8"), "new routes\n");
});

// The Expo CLI logs a generation error and still exits 0.
void test("fails when the Expo CLI wrote no typed routes", () => {
  const nothing = () => {};

  assert.throws(
    () => writeTypedRoutes(tempMobileDir(), nothing),
    /didn't write .*router\.d\.ts/u
  );
  assert.throws(
    () => writeTypedRoutes(mobileDirWithRoutes().dir, nothing),
    /didn't write .*router\.d\.ts/u
  );
});

// uniwind's own generator, from the install: `pnpm test:scripts` runs without
// one in CI (the Shell Scripts workflow uses Node built-ins only), so this
// check runs wherever the workspace is installed.
const UNIWIND_GENERATOR = fileURLToPath(
  new URL(
    "../node_modules/uniwind/dist/common/bundler/artifacts/dts.js",
    import.meta.url
  )
);

void test(
  "writes uniwind's own format, so Metro never rewrites it",
  { skip: !fs.existsSync(UNIWIND_GENERATOR) && "uniwind isn't installed" },
  () => {
    const source = fs.readFileSync(UNIWIND_GENERATOR, "utf-8");

    for (const line of UNIWIND_TYPES.split("\n")) {
      if (line.includes("themes:")) {
        assert.match(source, /themes: readonly \$\{stringifiedThemes\}/u);
      } else if (line !== "") {
        assert.ok(source.includes(line), `uniwind no longer writes: ${line}`);
      }
    }
  }
);
