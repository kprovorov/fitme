// Our own cookie banner is on in previews and local runs (FIT-1429). The
// browser test covers the live site's build, where it's off.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { isCookieBannerOn } from "../lib/cookie-banner-flag.ts";

afterEach(() => {
  delete process.env.NEXT_PUBLIC_VERCEL_ENV;
});

for (const environment of ["preview", "development", ""]) {
  void test(`the banner is on with VERCEL_ENV "${environment}"`, () => {
    process.env.NEXT_PUBLIC_VERCEL_ENV = environment;

    assert.equal(isCookieBannerOn(), true);
  });
}
