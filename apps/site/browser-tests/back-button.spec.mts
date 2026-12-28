// The browser's Back button can bring a page back as it was left, running since
// before the Visitor's latest answer (FIT-1432, ADR 0037). Only the full
// Chromium keeps such pages, so this file doesn't run on its headless shell.
import { expect } from "playwright/test";
import type { Page } from "playwright/test";

import {
  answer,
  banner,
  browse,
  choice,
  footerLink,
  GTM_LOADED,
  gtmRequests,
  ids,
  markedPage,
  markPage,
  names,
  namesOn,
  optIns,
  postHogCookies,
  postHogEntries,
} from "./cookies.mts";
import { test } from "./visitor.mts";

test.use({ channel: "chromium", cookieBanner: true });

/** Notes whether the page is brought back as it was left, on <html> and beyond it. */
const noteReturn = async (page: Page) => {
  await markPage(page);
  await page.evaluate(() => {
    window.addEventListener("pageshow", (event) => {
      // For a page that then reloads, which leaves nothing on <html>
      sessionStorage.setItem("wasBroughtBack", String(event.persisted));
    });
  });
};

const goBack = async (page: Page) => {
  await page.goBack({ waitUntil: "commit" });
  // Else it was loaded again, and there's nothing to test
  await page.waitForFunction(
    () => sessionStorage.getItem("wasBroughtBack") === "true"
  );
};

test("a page left while asking follows a rejection given since", async ({
  context,
  page,
  visitor,
}) => {
  await visitor.open(page, "/support");
  await noteReturn(page);
  await visitor.open(page, "/creators");
  await answer(page, "Reject");
  await goBack(page);

  await expect(banner(page)).toHaveCount(0);
  await expect(markedPage(page)).toHaveCount(1);
  await browse(page);
  await page.goto("about:blank");
  await visitor.openTab("/mcp");
  expect(namesOn(visitor, "/support")).toContain("$autocapture");
  expect(ids(visitor)).toEqual(["$posthog_cookieless"]);
  expect(gtmRequests(visitor)).toEqual([]);
  expect(await postHogCookies(context)).toEqual([]);
});

test("a page left while asking follows an acceptance given since", async ({
  page,
  visitor,
}) => {
  await visitor.open(page, "/support");
  await noteReturn(page);
  await visitor.open(page, "/creators");
  await answer(page, "Accept");
  await expect.poll(() => optIns(visitor)).toHaveLength(1);
  await goBack(page);

  await expect(banner(page)).toHaveCount(0);
  await expect
    .poll(() => gtmRequests(visitor))
    .toEqual([GTM_LOADED, GTM_LOADED]);
  await expect(markedPage(page)).toHaveCount(1);
  await browse(page);
  await page.goto("about:blank");
  await visitor.openTab("/mcp");
  expect(namesOn(visitor, "/support")).toContain("$autocapture");
  expect(optIns(visitor)).toHaveLength(1);
  expect(ids(visitor)).toHaveLength(1);
});

test("a page still asking when nothing was answered goes on asking", async ({
  page,
  visitor,
}) => {
  await visitor.open(page, "/support");
  await noteReturn(page);
  await visitor.open(page, "/creators");
  await goBack(page);

  await expect(banner(page)).toBeVisible();
  await expect(markedPage(page)).toHaveCount(1);
});

test("a banner left open is closed, since the answer is known", async ({
  page,
  visitor,
}) => {
  await visitor.store({ localStorage: choice("denied") });
  await visitor.open(page, "/support");
  await noteReturn(page);
  await footerLink(page).click();
  await visitor.open(page, "/creators");
  await footerLink(page).click();
  await answer(page, "Reject");
  await goBack(page);

  await expect(banner(page)).toHaveCount(0);
  await expect(markedPage(page)).toHaveCount(1);
});

test("a page left after Accept runs nothing once that's withdrawn", async ({
  context,
  page,
  visitor,
}) => {
  await visitor.store({ localStorage: choice("granted") });
  await visitor.open(page, "/support");
  await noteReturn(page);
  await visitor.open(page, "/creators");
  await footerLink(page).click();
  await answer(page, "Reject");
  await expect.poll(() => postHogCookies(context)).toEqual([]);
  await page.waitForLoadState("networkidle");
  const before = names(visitor).length;
  await goBack(page);

  // GTM can't be unloaded, so the page starts over
  await expect(markedPage(page)).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  await expect(banner(page)).toHaveCount(0);
  expect(gtmRequests(visitor)).toEqual([GTM_LOADED, GTM_LOADED]);
  expect(await postHogCookies(context)).toEqual([]);
  expect(await postHogEntries(page)).toEqual(["__ph_opt_in_out_phc_madeup"]);

  await browse(page);
  await page.goto("about:blank");
  await visitor.openTab("/mcp");
  expect(names(visitor, before)).toContain("$autocapture");
  expect(names(visitor, before)).not.toContain("$snapshot");
  expect(ids(visitor, before)).toEqual(["$posthog_cookieless"]);
});

test("a withdrawn identifier doesn't come back with a later Accept", async ({
  page,
  visitor,
}) => {
  await visitor.store({ localStorage: choice("granted") });
  await visitor.open(page, "/support");
  await noteReturn(page);
  await visitor.open(page, "/creators");
  await footerLink(page).click();
  await answer(page, "Reject");
  await page.waitForLoadState("load");
  await expect(banner(page)).toHaveCount(0);
  await footerLink(page).click();
  await answer(page, "Accept");
  await expect.poll(() => optIns(visitor)).toHaveLength(2);
  const before = names(visitor).length;

  const [withdrawn, current] = optIns(visitor).map(
    ({ properties }) => properties.distinct_id
  );

  await goBack(page);

  await expect(markedPage(page)).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  await browse(page);
  await page.goto("about:blank");
  await visitor.openTab("/mcp");
  expect(names(visitor, before)).toContain("$autocapture");
  expect(ids(visitor, before)).toContain(current);
  expect(ids(visitor, before)).not.toContain(withdrawn);
});
