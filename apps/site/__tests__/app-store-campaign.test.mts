// Every App Store link carries App Store Connect's campaign parameters once
// the provider token is set (FIT-1058): `pt` the token, `ct` the link's own
// campaign, `site-<location>`, and `mt=8`. Without the token it's the plain
// App Store URL.
import assert from "node:assert/strict";
import { test } from "node:test";

import { appStoreLinkUrl } from "../lib/site.ts";

const url = "https://apps.apple.com/app/apple-store/id6741153628";

// The locations of `AppStoreLinkLocation` (lib/analytics.ts), which
// app-store-links.test.mts holds to the tracking plan.
const locations = [
  "creator_page",
  "download_cta",
  "footer",
  "header",
  "home_hero",
  "mobile_menu",
  "page_hero",
] as const;

void test("with the token, each link carries pt, its own ct and mt=8", () => {
  for (const location of locations) {
    const link = new URL(
      appStoreLinkUrl(location, { providerToken: "123456", url })
    );

    assert.equal(link.origin + link.pathname, url);
    assert.deepEqual(Object.fromEntries(link.searchParams), {
      ct: `site-${location}`,
      mt: "8",
      pt: "123456",
    });
  }
});

void test("every campaign name fits App Store Connect's 40 characters", () => {
  for (const location of locations) {
    const link = new URL(
      appStoreLinkUrl(location, { providerToken: "1", url })
    );

    assert.ok((link.searchParams.get("ct") ?? "").length <= 40);
  }
});

void test("the campaign parameters keep a query the URL already has", () => {
  const link = new URL(
    appStoreLinkUrl("header", {
      providerToken: "123456",
      url: `${url}?l=en`,
    })
  );

  assert.equal(link.searchParams.get("l"), "en");
  assert.equal(link.searchParams.get("ct"), "site-header");
});

void test("a URL that can't be parsed stays as it is", () => {
  assert.equal(
    appStoreLinkUrl("header", {
      providerToken: "123456",
      url: "apps.apple.com/app/id6741153628",
    }),
    "apps.apple.com/app/id6741153628"
  );
});

void test("without the token, every link is the plain App Store URL", () => {
  for (const providerToken of [undefined, "", "  "]) {
    for (const location of locations) {
      assert.equal(appStoreLinkUrl(location, { providerToken, url }), url);
    }
  }
});
