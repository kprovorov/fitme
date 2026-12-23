// Every App Store link in the site's pages and components sends `App Store Clicked` with its
// `location` (FIT-1056). The typecheck holds `location` required on
// `AppStoreLink` and `AppStoreBadge`; this holds that no link reaches the App
// Store without going through them, and that every one names a location of
// the tracking plan. Blog posts' Markdown citation links to the listing
// aren't App Store links of the site's own and aren't counted.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

const siteDir = path.join(import.meta.dirname, "..");
const sourceDirs = ["app", "components", "lib"];
const sourceFile = /\.(?:mdx|ts|tsx)$/u;

const sourceFiles = sourceDirs.flatMap((dir) =>
  readdirSync(path.join(siteDir, dir), { recursive: true })
    .map(String)
    .filter((file) => sourceFile.test(file))
    .map((file) => path.join(dir, file))
);

const read = (file: string) => readFileSync(path.join(siteDir, file), "utf-8");

const filesMatching = (pattern: RegExp) =>
  sourceFiles.filter((file) => pattern.test(read(file))).toSorted();

void test("only AppStoreLink links to the App Store", () => {
  // `appStoreLinkUrl` adds the link's campaign (FIT-1058)
  assert.deepEqual(filesMatching(/\bappStore(?:Link)?Url\b/u), [
    path.join("components", "app-store-link.tsx"),
    path.join("lib", "site.ts"),
  ]);
  assert.deepEqual(filesMatching(/apps\.apple\.com/u), [
    path.join("lib", "site.ts"),
  ]);
});

void test("every App Store link names a location of the tracking plan", () => {
  const plan = read(path.join("lib", "analytics.ts"));
  const union = /type AppStoreLinkLocation =([^;]+);/u.exec(plan)?.[1] ?? "";

  const locations = new Set(
    [...union.matchAll(/"([a-z_]+)"/gu)].map(([, location]) => location)
  );

  assert.deepEqual([...locations].toSorted(), [
    "creator_page",
    "download_cta",
    "footer",
    "header",
    "home_hero",
    "mobile_menu",
    "page_hero",
  ]);

  const usages = sourceFiles.flatMap((file) =>
    [
      ...read(file).matchAll(/<(AppStoreBadge|AppStoreLink)\b(?:=>|[^>])*>/gu),
    ].map(([tag]) => ({ file, tag }))
  );

  assert.ok(usages.length > 0);

  for (const { file, tag } of usages) {
    const location = /\blocation="([a-z_]+)"/u.exec(tag)?.[1];

    // AppStoreBadge passes its own (required) `location` prop through
    const passesItsOwn =
      file === path.join("components", "app-store-badge.tsx") &&
      /\blocation=\{location\}/u.test(tag);

    assert.ok(
      (location !== undefined && locations.has(location)) || passesItsOwn,
      `${file}: ${tag} names no location of the tracking plan`
    );
  }
});
