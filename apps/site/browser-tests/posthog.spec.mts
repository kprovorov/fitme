// PostHog follows the Cookie choice (FIT-1430, ADR 0037): what it stores in a
// Visitor's browser and what it sends, before an answer and after each one.
import { expect } from "playwright/test";
import type { BrowserContext, Page } from "playwright/test";

import { test } from "./visitor.mts";
import type { Visitor } from "./visitor.mts";

test.use({ cookieBanner: true });

const DAY_MS = 24 * 60 * 60 * 1000;

/** Our own entry (`lib/cookie-choice.ts`). */
const choice = (
  analytics: "denied" | "granted",
  { days = 1, version = 1 } = {}
) => ({
  "fitme.cookie-choice": JSON.stringify({
    analytics,
    at: new Date(Date.now() - days * DAY_MS).toISOString(),
    version,
  }),
});

const KNOWN_ID = "019b0000-0000-7000-8000-000000000001";

const identity = JSON.stringify({
  $device_id: KNOWN_ID,
  $user_state: "anonymous",
  distinct_id: KNOWN_ID,
});

/** What PostHog keeps in the browser of a Visitor who accepted. */
const accepted = {
  cookies: { ph_phc_madeup_posthog: encodeURIComponent(identity) },
  localStorage: {
    __ph_opt_in_out_phc_madeup: "1",
    ph_phc_madeup_posthog: identity,
  },
};

const answer = (page: Page, button: "Accept" | "Reject") =>
  page
    .getByRole("region", { name: "Cookies on Fitme" })
    .getByRole("button", { name: button })
    .click();

/** Moves and scrolls on a page, then follows a link to another. */
const browse = async (page: Page) => {
  await page.mouse.move(300, 300);
  await page.mouse.wheel(0, 900);
  await page.mouse.click(5, 300);
  // PostHog takes the pointer's place once it has rested for half a second
  await page.waitForTimeout(600);
  await page.getByRole("contentinfo").getByText("Support").click();
  await page.waitForURL("**/support");
  await page.mouse.move(200, 200);
};

/**
 * Leaves the site, then comes back in another tab. PostHog sends what it still
 * holds as a page is left, so once it has started there, everything is out.
 */
const comeBack = async (page: Page, visitor: Visitor) => {
  await page.goto("about:blank");

  return await visitor.openTab("/creators");
};

const names = (visitor: Visitor) =>
  visitor.postHogEvents().map(({ event }) => event);

/** Everyone PostHog was told about, by the id it gave them. */
const ids = (visitor: Visitor) => [
  ...new Set(
    visitor.postHogEvents().map(({ properties }) => properties.distinct_id)
  ),
];

const optIns = (visitor: Visitor) =>
  visitor.postHogEvents().filter(({ event }) => event === "$opt_in");

const postHogCookies = async (context: BrowserContext) => {
  const cookies = await context.cookies();

  return cookies
    .map(({ name }) => name)
    .filter((name) => name.startsWith("ph_"));
};

/** PostHog's entries in the browser's storage, but the time of a refusal. */
const postHogEntries = (page: Page) =>
  page.evaluate(() =>
    [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter(
      (key) => key.startsWith("ph_") || key === "__ph_opt_in_out_phc_madeup"
    )
  );

const heatmapData = (visitor: Visitor) =>
  visitor
    .postHogEvents()
    .filter(
      ({ event, properties }) =>
        event === "$$heatmap" || "$heatmap_data" in properties
    );

/** How far down a page they scrolled, which goes out with the next page view. */
const scrollDepths = (visitor: Visitor) =>
  visitor
    .postHogEvents()
    .flatMap(({ properties }) => Object.keys(properties))
    .filter((name) => /scroll|_content/u.test(name));

test("before an answer, PostHog sends and stores nothing", async ({
  context,
  page,
  visitor,
}) => {
  await visitor.open(page, "/");
  await browse(page);
  const tab = await comeBack(page, visitor);

  expect(names(visitor)).toEqual([]);
  expect(await postHogCookies(context)).toEqual([]);
  expect(await postHogEntries(tab)).toEqual([]);
});

test("Accept starts PostHog without a reload, and the answer holds", async ({
  context,
  page,
  visitor,
}) => {
  await visitor.open(page, "/");
  await page.evaluate(() => {
    document.documentElement.dataset.sameLoad = "true";
  });
  await answer(page, "Accept");
  // The opt-in event is the proof of consent: it carries what was agreed to
  await expect.poll(() => optIns(visitor)).toHaveLength(1);
  expect(optIns(visitor)[0]?.properties).toMatchObject({
    cookie_banner_version: 1,
  });
  expect(await postHogCookies(context)).toEqual(["ph_phc_madeup_posthog"]);
  await page.waitForLoadState("networkidle");
  await browse(page);
  await expect(page.locator("html[data-same-load]")).toHaveCount(1);

  const tab = await comeBack(page, visitor);
  expect(names(visitor)).toEqual(
    expect.arrayContaining([
      "$autocapture",
      "$pageview",
      "$snapshot",
      "$$heatmap",
    ])
  );
  expect(scrollDepths(visitor)).toContain("$prev_pageview_max_scroll");

  // After a reload too: the same Visitor, and no second opt-in event
  await visitor.open(tab, "/creators");
  await browse(tab);
  await comeBack(tab, visitor);
  expect(optIns(visitor)).toHaveLength(1);
  expect(ids(visitor)).toHaveLength(1);
});

test("Reject counts the Visitor without cookies, and the answer holds", async ({
  context,
  page,
  visitor,
}) => {
  await visitor.open(page, "/");
  await answer(page, "Reject");
  await browse(page);
  // Page speed goes out 5 seconds after it's measured
  await expect
    .poll(() => names(visitor), { timeout: 10_000 })
    .toContain("$web_vitals");
  await comeBack(page, visitor);
  const before = names(visitor);
  expect(before).toEqual(expect.arrayContaining(["$autocapture", "$pageview"]));

  // After a reload too
  await visitor.open(page, "/");
  await browse(page);
  const tab = await comeBack(page, visitor);
  expect(names(visitor).slice(before.length)).toEqual(
    expect.arrayContaining(["$autocapture", "$pageview"])
  );

  expect(names(visitor)).not.toContain("$opt_in");
  expect(names(visitor)).not.toContain("$snapshot");
  expect(heatmapData(visitor)).toEqual([]);
  expect(scrollDepths(visitor)).toEqual([]);
  expect(ids(visitor)).toEqual(["$posthog_cookieless"]);
  expect(await postHogCookies(context)).toEqual([]);
  // Its own note of the refusal, and no identifier
  expect(await postHogEntries(tab)).toEqual(["__ph_opt_in_out_phc_madeup"]);
});

test("Accept works in a tab still asking after another one accepted", async ({
  page,
  visitor,
}) => {
  await visitor.open(page, "/");
  const other = await visitor.openTab("/creators");
  await answer(other, "Accept");
  await expect.poll(() => optIns(visitor)).toHaveLength(1);
  await other.close();

  await answer(page, "Accept");
  await page.waitForLoadState("networkidle");
  await browse(page);
  const before = names(visitor).length;
  await comeBack(page, visitor);

  // Held back until this tab was left, so they're its own
  expect(names(visitor).slice(before)).toContain("$$heatmap");
  expect(optIns(visitor)).toHaveLength(1);
});

// Proves the tests below hand PostHog something it reads: with a valid choice
// it goes on under the same id
test("a Visitor who accepted earlier is recognized", async ({
  page,
  visitor,
}) => {
  await visitor.store({
    ...accepted,
    localStorage: { ...accepted.localStorage, ...choice("granted") },
  });
  await visitor.open(page, "/");
  await browse(page);
  await comeBack(page, visitor);

  expect(names(visitor)).toEqual(
    expect.arrayContaining(["$pageview", "$snapshot", "$$heatmap"])
  );
  expect(optIns(visitor)).toEqual([]);
  expect(ids(visitor)).toEqual([KNOWN_ID]);
});

const noLongerValid = {
  "an expired acceptance": choice("granted", { days: 367 }),
  "an acceptance of an older version": choice("granted", { version: 0 }),
  "an acceptance only PostHog holds": {},
};

for (const [name, ours] of Object.entries(noLongerValid)) {
  test(`${name} is forgotten before anything is sent, and asked for again`, async ({
    context,
    page,
    visitor,
  }) => {
    await visitor.store({
      ...accepted,
      localStorage: { ...accepted.localStorage, ...ours },
    });
    // What a tab keeps after a visit
    await page.addInitScript((id) => {
      sessionStorage.setItem("ph_phc_madeup_window_id", JSON.stringify(id));
    }, KNOWN_ID);
    await visitor.open(page, "/");
    expect(await postHogCookies(context)).toEqual([]);
    expect(await postHogEntries(page)).toEqual([]);
    await browse(page);
    expect(names(visitor)).toEqual([]);

    // On the page that found the old id, so it can't come back from memory
    await answer(page, "Accept");
    await expect.poll(() => optIns(visitor)).toHaveLength(1);
    await page.waitForLoadState("networkidle");
    await browse(page);
    await comeBack(page, visitor);

    expect(optIns(visitor)).toHaveLength(1);
    // A new Visitor to PostHog: nothing went out under the old id
    expect(ids(visitor)).toHaveLength(1);
    expect(JSON.stringify(visitor.postHogEvents())).not.toContain(KNOWN_ID);
  });
}

test("a rejection wins over an acceptance PostHog still holds", async ({
  context,
  page,
  visitor,
}) => {
  await visitor.store({
    ...accepted,
    localStorage: { ...accepted.localStorage, ...choice("denied") },
  });
  await visitor.open(page, "/");
  await browse(page);
  await comeBack(page, visitor);

  expect(names(visitor)).toContain("$pageview");
  expect(names(visitor)).not.toContain("$snapshot");
  expect(heatmapData(visitor)).toEqual([]);
  expect(ids(visitor)).toEqual(["$posthog_cookieless"]);
  expect(JSON.stringify(visitor.postHogEvents())).not.toContain(KNOWN_ID);
  expect(await postHogCookies(context)).toEqual([]);
});

test.describe("with the flag off", () => {
  test.use({ cookieBanner: false });

  test("PostHog follows Cookiebot, not our Cookie choice", async ({
    page,
    visitor,
  }) => {
    await visitor.store({ localStorage: choice("granted") });
    await visitor.open(page, "/");
    await browse(page);
    const tab = await comeBack(page, visitor);
    expect(names(visitor)).toEqual([]);

    // As Cookiebot does when its banner is accepted
    await tab.evaluate(() => {
      Object.assign(window, {
        Cookiebot: { consent: { statistics: true }, hasResponse: true },
      });
      window.dispatchEvent(new Event("CookiebotOnAccept"));
    });
    await expect.poll(() => optIns(visitor)).toHaveLength(1);
    expect(optIns(visitor)[0]?.properties).not.toHaveProperty(
      "cookie_banner_version"
    );
  });
});
