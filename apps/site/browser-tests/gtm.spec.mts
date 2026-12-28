// Google Tag Manager waits for the Cookie choice (FIT-1431, ADR 0037): only a
// Visitor who accepted ever contacts Google for it.
import { expect } from "playwright/test";
import type { Page } from "playwright/test";

import { answer, choice, GTM_LOADED, gtmRequests } from "./cookies.mts";
import { test } from "./visitor.mts";

declare global {
  interface Window {
    /** The data layer as GTM found it, noted by `noteDataLayer`'s script. */
    foundByGtm?: { kind: string; values: unknown[] }[];
  }
}

test.use({ cookieBanner: true });

test("with no answer, nothing is asked of Google", async ({
  page,
  visitor,
}) => {
  await visitor.open(page, "/");
  await visitor.open(page, "/support");

  expect(gtmRequests(visitor)).toEqual([]);
});

test("Reject asks nothing of Google, on this page or the next", async ({
  page,
  visitor,
}) => {
  await visitor.open(page, "/");
  await answer(page, "Reject");
  await visitor.open(page, "/support");

  expect(gtmRequests(visitor)).toEqual([]);
});

test("Accept loads GTM once, without a page reload", async ({
  page,
  visitor,
}) => {
  await visitor.open(page, "/");
  await page.evaluate(() => {
    document.documentElement.dataset.samePage = "true";
  });
  await answer(page, "Accept");
  await expect.poll(() => gtmRequests(visitor)).toEqual([GTM_LOADED]);

  // Nor again on the next page, which the site opens without a full load
  await page.getByRole("contentinfo").getByText("Support").click();
  await page.waitForURL("**/support");
  await page.waitForLoadState("networkidle");

  await expect(page.locator("html[data-same-page]")).toHaveCount(1);
  expect(gtmRequests(visitor)).toEqual([GTM_LOADED]);
});

test("an acceptance already stored loads GTM on page load", async ({
  page,
  visitor,
}) => {
  await visitor.store({
    localStorage: choice("granted", { days: 364 }),
  });
  await visitor.open(page, "/support");

  expect(gtmRequests(visitor)).toEqual([GTM_LOADED]);
});

test("an expired acceptance doesn't", async ({ page, visitor }) => {
  await visitor.store({
    localStorage: choice("granted", { days: 367 }),
  });
  await visitor.open(page, "/support");

  expect(gtmRequests(visitor)).toEqual([]);
});

/** Answers as GTM's script, which notes the data layer it finds as it starts. */
const noteDataLayer = async (page: Page) => {
  await page.route("https://www.googletagmanager.com/**", (route) =>
    route.fulfill({
      body: `window.foundByGtm = window.dataLayer.map((entry) => ({
        kind: Object.prototype.toString.call(entry),
        values: Object.values(entry),
      }));`,
      contentType: "text/javascript",
    })
  );
};

const foundByGtm = async (page: Page) => {
  const found = await page.waitForFunction(() => window.foundByGtm);

  return await found.jsonValue();
};

/** GTM's own first entry: when it started. */
const START = {
  kind: "[object Object]",
  values: [expect.any(Number), "gtm.js"],
};

/** What Google's `gtag` function pushes: its `arguments`, not a list. */
const CONSENT = {
  kind: "[object Arguments]",
  values: [
    "consent",
    "default",
    {
      ad_personalization: "denied",
      ad_storage: "denied",
      ad_user_data: "denied",
      analytics_storage: "granted",
    },
  ],
};

test("Accept sets Consent Mode before GTM starts", async ({
  page,
  visitor,
}) => {
  await noteDataLayer(page);
  await visitor.open(page, "/");
  await answer(page, "Accept");

  expect(await foundByGtm(page)).toEqual([CONSENT, START]);
});

test("a stored acceptance sets Consent Mode before GTM starts", async ({
  page,
  visitor,
}) => {
  await noteDataLayer(page);
  await visitor.store({
    localStorage: choice("granted", { days: 1 }),
  });
  await visitor.open(page, "/");

  expect(await foundByGtm(page)).toEqual([CONSENT, START]);
});

test.describe("with the flag off", () => {
  test.use({ cookieBanner: false });

  // Proves the tests that nothing is asked of Google can fail
  test("GTM loads for everyone", async ({ page, visitor }) => {
    await visitor.open(page, "/");

    expect(gtmRequests(visitor)).toEqual([GTM_LOADED]);
  });

  test("the site sets no Consent Mode of its own", async ({
    page,
    visitor,
  }) => {
    await noteDataLayer(page);
    await visitor.open(page, "/");

    expect(await foundByGtm(page)).toEqual([START]);
  });
});
