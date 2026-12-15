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

// The mobile app sends RevenueCat the User's account identifier, email and
// name (`components/auth-sync.tsx`), and account deletion deletes that
// customer (`apps/webhooks/src/revenuecat.ts`, FIT-1208): the policy says so
// wherever it names RevenueCat (FIT-1209).
const subscriptions = page.slice(
  page.indexOf("const SubscriptionsSection"),
  page.indexOf("const WebsiteSection")
);

const prose = (text: string) => text.replaceAll(/\s+/gu, " ");

void test("the policy says what RevenueCat gets and why", () => {
  assert.ok(subscriptions.length > 0, "the policy has no SubscriptionsSection");
  const text = prose(subscriptions);
  assert.match(text, /RevenueCat/u);
  assert.match(text, /account identifier, email address and name/u);
  assert.match(text, /recognise You/u);
  assert.match(page, /<SubscriptionsSection \/>/u);
});

void test("the policy says account deletion deletes the RevenueCat customer", () => {
  assert.match(
    prose(subscriptions),
    /When You delete Your Account, RevenueCat deletes/u
  );
});

void test("no sentence says RevenueCat gets the account identifier alone", () => {
  assert.ok(
    !prose(page).includes(
      "processes Your account identifier to check Your subscription"
    ),
    "the transfer section says RevenueCat gets the account identifier alone"
  );
});
