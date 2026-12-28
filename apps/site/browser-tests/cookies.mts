// What the specs about the Cookie choice share: answering our banner, and
// reading what the site then stores and asks for.
import type { BrowserContext, Page } from "playwright/test";

import type { Visitor } from "./visitor.mts";

/** Our own entry (`lib/cookie-choice.ts`). */
const STORAGE_KEY = "fitme.cookie-choice";

const DAY_MS = 24 * 60 * 60 * 1000;

const daysAgo = (days: number) =>
  new Date(Date.now() - days * DAY_MS).toISOString();

/** A Cookie choice as the browser holds it, for `visitor.store`. */
const choice = (
  analytics: "denied" | "granted",
  { days = 1, version = 1 } = {}
) => ({
  [STORAGE_KEY]: JSON.stringify({ analytics, at: daysAgo(days), version }),
});

const storedChoice = (page: Page) =>
  page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);

const banner = (page: Page) =>
  page.getByRole("region", { name: "Cookies on Fitme" });

const answer = (page: Page, button: "Accept" | "Reject") =>
  banner(page).getByRole("button", { name: button }).click();

/** Moves and scrolls on a page, then follows a link to another. */
const browse = async (page: Page) => {
  await page.mouse.move(300, 300);
  await page.mouse.wheel(0, 900);
  await page.mouse.click(5, 300);
  // PostHog takes the pointer's place once it has rested for half a second
  await page.waitForTimeout(600);
  await page.getByRole("contentinfo").getByText("Support").click();
  // A page that was brought back never tells Playwright it has loaded
  await page.waitForURL("**/support", { waitUntil: "commit" });
  await page.mouse.move(200, 200);
};

/** The footer's way back to the banner. */
const footerLink = (page: Page) =>
  page.getByRole("contentinfo").getByRole("link", { name: "Cookie settings" });

/** Notes on <html> that this is still the page that was loaded. */
const markPage = (page: Page) =>
  page.evaluate(() => {
    document.documentElement.dataset.sameLoad = "true";
  });

const markedPage = (page: Page) => page.locator("html[data-same-load]");

const postHogCookies = async (context: BrowserContext) => {
  const cookies = await context.cookies();

  return cookies.flatMap(({ name }) => (name.startsWith("ph_") ? [name] : []));
};

/** PostHog's entries in the browser's storage, but the time of a refusal. */
const postHogEntries = (page: Page) =>
  page.evaluate(() =>
    [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter(
      (key) => key.startsWith("ph_") || key === "__ph_opt_in_out_phc_madeup"
    )
  );

/** The events sent to PostHog; with `after`, only those after that many. */
const names = (visitor: Visitor, after = 0) =>
  visitor
    .postHogEvents()
    .slice(after)
    .map(({ event }) => event);

/** Everyone PostHog was told about, by the id it gave them. */
const ids = (visitor: Visitor, after = 0) => [
  ...new Set(
    visitor
      .postHogEvents()
      .slice(after)
      .map(({ properties }) => properties.distinct_id)
  ),
];

/** The events sent about one page. */
const namesOn = (visitor: Visitor, pathname: string) =>
  visitor
    .postHogEvents()
    .flatMap(({ event, properties }) =>
      properties.$pathname === pathname ? [event] : []
    );

const optIns = (visitor: Visitor) =>
  visitor.postHogEvents().filter(({ event }) => event === "$opt_in");

const isGtmHost = (hostname: string) =>
  hostname === "googletagmanager.com" ||
  hostname.endsWith(".googletagmanager.com");

/** What was asked of Google Tag Manager so far. */
const gtmRequests = ({ requests }: Visitor) =>
  requests.flatMap(({ url }) =>
    isGtmHost(url.hostname) ? [`${url.pathname}${url.search}`] : []
  );

const GTM_LOADED = "/gtm.js?id=GTM-MADEUP";

export {
  answer,
  banner,
  browse,
  choice,
  daysAgo,
  footerLink,
  gtmRequests,
  GTM_LOADED,
  ids,
  markedPage,
  markPage,
  names,
  namesOn,
  optIns,
  postHogCookies,
  postHogEntries,
  STORAGE_KEY,
  storedChoice,
};
