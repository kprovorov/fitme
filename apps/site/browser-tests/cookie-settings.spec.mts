// "Cookie settings" (FIT-1432, ADR 0037): a Visitor changes their Cookie choice
// as easily as they gave it, and every tab they have open follows.
import { expect } from "playwright/test";
import type { Page } from "playwright/test";

import {
  answer,
  banner,
  browse,
  choice,
  GTM_LOADED,
  gtmRequests,
  ids,
  names,
  optIns,
  postHogCookies,
  postHogEntries,
  storedChoice,
} from "./cookies.mts";
import { test } from "./visitor.mts";

test.use({ contextOptions: { reducedMotion: "reduce" }, cookieBanner: true });

const footerLink = (page: Page) =>
  page.getByRole("contentinfo").getByRole("link", { name: "Cookie settings" });

const policyButton = (page: Page) =>
  page.getByRole("main").getByRole("button", { name: "Cookie Settings" });

/** Each way back to the banner, on a page that has it. */
const WAYS = [
  { address: "/", control: footerLink, name: "the footer link" },
  { address: "/no-such-page", control: footerLink, name: "a missing page's" },
  { address: "/privacy", control: footerLink, name: "the policy's footer" },
  { address: "/privacy", control: policyButton, name: "the policy's button" },
];

/** Notes on <html> that this is still the page that was loaded. */
const markPage = (page: Page) =>
  page.evaluate(() => {
    document.documentElement.dataset.sameLoad = "true";
  });

const markedPage = (page: Page) => page.locator("html[data-same-load]");

/** Waits until the page has loaded again, and asks for nothing more. */
const expectReload = async (page: Page) => {
  await expect(markedPage(page)).toHaveCount(0);
  await page.waitForLoadState("networkidle");
};

for (const { address, control, name } of WAYS) {
  test(`${name} opens the banner and gets focus back`, async ({
    page,
    visitor,
  }) => {
    await visitor.store({ localStorage: choice("denied") });
    await visitor.open(page, address);
    await expect(banner(page)).toHaveCount(0);

    await control(page).focus();
    await page.keyboard.press("Enter");
    await expect(banner(page)).toBeFocused();
    await expect(banner(page)).toBeInViewport({ ratio: 1 });

    // On to its first control, and to Reject
    await page.keyboard.press("Tab");
    await expect(
      banner(page).getByRole("link", { name: "Privacy Policy" })
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");

    await expect(banner(page)).toHaveCount(0);
    await expect(control(page)).toBeFocused();
    expect(new URL(page.url()).pathname + new URL(page.url()).hash).toBe(
      address
    );
  });
}

test("opened by mouse, it takes focus and gives it back too", async ({
  page,
  visitor,
}) => {
  await visitor.store({ localStorage: choice("denied") });
  await visitor.open(page, "/privacy");

  // Twice: opening it again works like the first time
  for (const control of [footerLink, policyButton]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- One after the other.
    await control(page).click();
    // oxlint-disable-next-line eslint/no-await-in-loop
    await expect(banner(page)).toBeFocused();
    // oxlint-disable-next-line eslint/no-await-in-loop
    await answer(page, "Reject");
    // oxlint-disable-next-line eslint/no-await-in-loop
    await expect(control(page)).toBeFocused();
  }
});

test("a banner that's still asking takes focus as well", async ({
  page,
  visitor,
}) => {
  await visitor.open(page, "/support");
  await footerLink(page).click();
  await expect(banner(page)).toBeFocused();
  await answer(page, "Reject");

  await expect(banner(page)).toHaveCount(0);
  await expect(footerLink(page)).toBeFocused();
});

test("the opened banner stays until it's answered", async ({
  page,
  visitor,
}) => {
  await visitor.store({ localStorage: choice("denied") });
  await visitor.open(page, "/support");
  await footerLink(page).click();
  await page.getByRole("contentinfo").getByText("Privacy").click();
  await page.waitForURL("**/privacy");

  await expect(banner(page)).toBeVisible();
});

for (const { analytics, button } of [
  { analytics: "denied", button: "Reject" },
  { analytics: "granted", button: "Accept" },
] as const) {
  test(`${button} again closes the banner and changes nothing`, async ({
    page,
    visitor,
  }) => {
    await visitor.store({ localStorage: choice(analytics, { days: 200 }) });
    await visitor.open(page, "/support");
    await markPage(page);
    const before = await storedChoice(page);
    const kept = await postHogEntries(page);

    const [asked, known, proofs] = [
      gtmRequests(visitor),
      ids(visitor),
      optIns(visitor).length,
    ];

    await footerLink(page).click();
    await answer(page, button);
    await expect(banner(page)).toHaveCount(0);
    await page.waitForLoadState("networkidle");

    // The date too
    expect(await storedChoice(page)).toBe(before);
    expect(await postHogEntries(page)).toEqual(kept);
    await expect(markedPage(page)).toHaveCount(1);
    await page.goto("about:blank");
    await visitor.openTab("/creators");
    expect(gtmRequests(visitor).slice(asked.length)).toEqual(
      // The new tab's own
      analytics === "granted" ? [GTM_LOADED] : []
    );
    expect(ids(visitor)).toEqual(
      known.length > 0 ? known : [expect.any(String)]
    );
    expect(optIns(visitor)).toHaveLength(proofs);
  });
}

test("Reject to Accept starts PostHog and GTM without a reload", async ({
  context,
  page,
  visitor,
}) => {
  await visitor.store({ localStorage: choice("denied") });
  await visitor.open(page, "/support");
  await markPage(page);
  expect(gtmRequests(visitor)).toEqual([]);
  await footerLink(page).click();
  await answer(page, "Accept");

  await expect.poll(() => optIns(visitor)).toHaveLength(1);
  await expect.poll(() => gtmRequests(visitor)).toEqual([GTM_LOADED]);
  expect(await postHogCookies(context)).toEqual(["ph_phc_madeup_posthog"]);
  expect(await storedChoice(page)).toContain("granted");
  await expect(banner(page)).toHaveCount(0);
  await expect(footerLink(page)).toBeFocused();
  await page.waitForLoadState("networkidle");
  await expect(markedPage(page)).toHaveCount(1);
});

test("Accept to Reject reloads the page with nothing left running", async ({
  context,
  page,
  visitor,
}) => {
  await visitor.open(page, "/support");
  await answer(page, "Accept");
  await expect.poll(() => optIns(visitor)).toHaveLength(1);
  await page.waitForLoadState("networkidle");
  const acceptedAt = await storedChoice(page);
  expect(gtmRequests(visitor)).toEqual([GTM_LOADED]);
  expect(await postHogCookies(context)).toEqual(["ph_phc_madeup_posthog"]);

  await markPage(page);
  await footerLink(page).click();
  await answer(page, "Reject");
  await expectReload(page);

  const rejected = await storedChoice(page);
  expect(rejected).toContain("denied");
  expect(rejected).not.toBe(acceptedAt);
  await expect(banner(page)).toHaveCount(0);
  expect(await postHogCookies(context)).toEqual([]);
  // Its own note of the refusal, and no identifier
  expect(await postHogEntries(page)).toEqual(["__ph_opt_in_out_phc_madeup"]);

  // What was collected before is out by now
  const before = names(visitor).length;
  await browse(page);
  await page.goto("about:blank");
  const tab = await visitor.openTab("/creators");

  expect(names(visitor, before)).toContain("$autocapture");
  expect(names(visitor, before)).not.toContain("$snapshot");
  expect(names(visitor, before)).not.toContain("$$heatmap");
  expect(ids(visitor, before)).toEqual(["$posthog_cookieless"]);
  expect(gtmRequests(visitor)).toEqual([GTM_LOADED]);
  expect(await postHogCookies(context)).toEqual([]);
  await expect(banner(tab)).toHaveCount(0);
});

test("with storage blocked, Accept to Reject leaves nothing running", async ({
  context,
  page,
  visitor,
}) => {
  await context.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get: () => {
        throw new DOMException("Access is denied", "SecurityError");
      },
    });
  });
  await visitor.open(page, "/support");
  await answer(page, "Accept");
  await expect.poll(() => gtmRequests(visitor)).toEqual([GTM_LOADED]);
  await markPage(page);
  await footerLink(page).click();
  await answer(page, "Reject");
  await expectReload(page);

  // The browser kept no answer, so it asks again
  await expect(banner(page)).toBeVisible();
  expect(gtmRequests(visitor)).toEqual([GTM_LOADED]);
  expect(await postHogCookies(context)).toEqual([]);
});

test("with storage full, a withdrawal isn't undone by the reload", async ({
  page,
  visitor,
}) => {
  await visitor.store({ localStorage: choice("granted") });
  await visitor.open(page, "/support");
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("The quota is exceeded", "QuotaExceededError");
    };
  });
  await markPage(page);
  await footerLink(page).click();
  await answer(page, "Reject");
  await expectReload(page);

  expect(await storedChoice(page)).toBeNull();
  await expect(banner(page)).toBeVisible();
  expect(gtmRequests(visitor)).toEqual([GTM_LOADED]);
});

test("Accept in one tab applies in the others, as one Visitor", async ({
  context,
  page,
  visitor,
}) => {
  await visitor.open(page, "/support");
  const other = await visitor.openTab("/creators");
  await markPage(page);
  await answer(other, "Accept");

  await expect(banner(page)).toHaveCount(0);
  await expect
    .poll(() => gtmRequests(visitor))
    .toEqual([GTM_LOADED, GTM_LOADED]);
  await page.waitForLoadState("networkidle");
  await expect(markedPage(page)).toHaveCount(1);
  await other.close();
  const before = names(visitor).length;

  await page.bringToFront();
  await browse(page);
  await page.goto("about:blank");
  await visitor.openTab("/mcp");

  // Held back until this tab was left, so they're its own
  expect(names(visitor, before)).toEqual(
    expect.arrayContaining(["$snapshot", "$$heatmap"])
  );
  expect(optIns(visitor)).toHaveLength(1);
  expect(ids(visitor)).toHaveLength(1);
  expect(await postHogCookies(context)).toEqual(["ph_phc_madeup_posthog"]);
});

test("Reject in one tab applies in the others", async ({
  context,
  page,
  visitor,
}) => {
  await visitor.open(page, "/support");
  const other = await visitor.openTab("/creators");
  await markPage(page);
  await answer(other, "Reject");

  await expect(banner(page)).toHaveCount(0);
  await other.close();
  await page.goto("about:blank");
  await visitor.openTab("/mcp");

  expect(names(visitor)).toContain("$pageview");
  expect(ids(visitor)).toEqual(["$posthog_cookieless"]);
  expect(gtmRequests(visitor)).toEqual([]);
  expect(await postHogCookies(context)).toEqual([]);
});

test("a banner opened in one tab closes with an answer in another", async ({
  page,
  visitor,
}) => {
  await visitor.store({ localStorage: choice("denied") });
  await visitor.open(page, "/support");
  const other = await visitor.openTab("/creators");
  await footerLink(page).click();
  await expect(banner(page)).toBeVisible();
  await footerLink(other).click();
  await answer(other, "Accept");

  await expect(banner(page)).toHaveCount(0);
  await expect(footerLink(page)).toBeFocused();
});

test("a withdrawal in one tab reloads the others", async ({
  context,
  page,
  visitor,
}) => {
  await visitor.store({ localStorage: choice("granted") });
  await visitor.open(page, "/support");
  const other = await visitor.openTab("/creators");
  await markPage(page);
  await markPage(other);
  await footerLink(other).click();
  await answer(other, "Reject");
  await expectReload(other);
  await expectReload(page);

  // One for each tab, before the withdrawal
  expect(gtmRequests(visitor)).toEqual([GTM_LOADED, GTM_LOADED]);
  expect(await postHogCookies(context)).toEqual([]);

  for (const tab of [other, page]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- One after the other.
    expect(await postHogEntries(tab)).toEqual(["__ph_opt_in_out_phc_madeup"]);
    // oxlint-disable-next-line eslint/no-await-in-loop
    await expect(banner(tab)).toHaveCount(0);
  }

  const before = names(visitor).length;
  await page.bringToFront();
  await browse(page);
  await page.goto("about:blank");
  await visitor.openTab("/mcp");

  expect(names(visitor, before)).toContain("$autocapture");
  expect(names(visitor, before)).not.toContain("$snapshot");
  expect(ids(visitor, before)).toEqual(["$posthog_cookieless"]);
});

test.describe("with the flag off", () => {
  test.use({ cookieBanner: false });

  for (const { address, control, name } of WAYS) {
    test(`${name} opens Cookiebot`, async ({ page, visitor }) => {
      await visitor.open(page, address);
      await page.evaluate(() => {
        Object.assign(window, {
          Cookiebot: {
            renew: () => {
              document.documentElement.dataset.renewed = "true";
            },
          },
        });
      });
      await control(page).click();

      await expect(page.locator("html[data-renewed]")).toHaveCount(1);
      await expect(banner(page)).toHaveCount(0);
      expect(new URL(page.url()).pathname).toBe(address);
    });
  }

  test("without Cookiebot, the link leads to the button, which says so", async ({
    page,
    visitor,
  }) => {
    await visitor.open(page, "/support");
    await footerLink(page).click();
    await page.waitForURL("**/privacy#cookie-settings");
    await policyButton(page).click();

    await expect(page.getByRole("status")).toContainText(
      "Cookie settings couldn't load"
    );
    await expect(banner(page)).toHaveCount(0);
  });
});
