// PostHog starts only in production, with our own cookie banner too
// (FIT-1430). The browser test opens the live site's build, so what a preview
// and a local run do is checked here.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { postHogKey } from "../lib/posthog-key.ts";

afterEach(() => {
  delete process.env.NEXT_PUBLIC_POSTHOG_KEY;
  delete process.env.NEXT_PUBLIC_VERCEL_ENV;
});

void test("a production deployment starts PostHog with its key", () => {
  process.env.NEXT_PUBLIC_POSTHOG_KEY = "phc_madeup";
  process.env.NEXT_PUBLIC_VERCEL_ENV = "production";

  assert.equal(postHogKey(), "phc_madeup");
});

for (const environment of ["preview", "development", ""]) {
  void test(`PostHog doesn't start with VERCEL_ENV "${environment}"`, () => {
    process.env.NEXT_PUBLIC_POSTHOG_KEY = "phc_madeup";
    process.env.NEXT_PUBLIC_VERCEL_ENV = environment;

    assert.equal(postHogKey(), "");
  });
}

void test("PostHog doesn't start in production without a key", () => {
  process.env.NEXT_PUBLIC_VERCEL_ENV = "production";

  assert.equal(postHogKey(), "");
});
