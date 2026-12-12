// The privacy policy names every tool fitmeproject.com loads (FIT-1064): a
// tool added to the site's layout or its browser instrumentation fails this
// until the policy describes it, and the policy offers the way to change the
// cookie choice.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

const siteDir = path.join(import.meta.dirname, "..");
const read = (file: string) => readFileSync(path.join(siteDir, file), "utf-8");

const page = read(path.join("app", "privacy", "page.tsx"));

// The website's own section: the app's sections name PostHog and Sentry too
const policy = page.slice(
  page.indexOf("const WebsiteSection"),
  page.indexOf("const PersonalDataHandling")
);

const loaded = `${read(path.join("app", "layout.tsx"))}\n${read("instrumentation-client.ts")}`;

/** Each tool the site can load, by the import that loads it, and its name. */
const TOOLS = [
  { importedFrom: "posthog-js", name: "PostHog" },
  { importedFrom: "@sentry/nextjs", name: "Sentry" },
  { importedFrom: "@vercel/analytics", name: "Vercel Web Analytics" },
  { importedFrom: "@vercel/speed-insights", name: "Vercel Speed Insights" },
  { importedFrom: "@next/third-parties/google", name: "Google Tag Manager" },
];

void test("the policy names every tool the site loads", () => {
  assert.ok(policy.length > 0, "the policy has no WebsiteSection");

  for (const { importedFrom, name } of TOOLS) {
    if (loaded.includes(`from "${importedFrom}`)) {
      assert.ok(policy.includes(name), `the policy doesn't name ${name}`);
    }
  }
});

void test("the policy names Cookiebot, which the GTM container loads", () => {
  assert.ok(policy.includes("Cookiebot"));
});

void test("the policy offers the way to change the cookie choice", () => {
  assert.match(policy, /<CookieSettingsButton\b/u);
});
