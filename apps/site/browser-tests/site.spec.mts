// The built site in a real browser (FIT-1427): what a Visitor sees, what's
// stored in their browser and what leaves it. Nothing the browser sends reaches
// PostHog, Google or Sentry (visitor.mts, front.mts).
import { expect } from "playwright/test";
import type { Page } from "playwright/test";

import { test } from "./visitor.mts";
import type { Visitor } from "./visitor.mts";

/** Opens a page, then moves, scrolls and clicks on it. */
const read = async (page: Page, visitor: Visitor, address: string) => {
  await visitor.open(page, address);
  await page.mouse.move(300, 300);
  await page.mouse.wheel(0, 900);
  await page.mouse.click(5, 300);
};

/**
 * Reads two pages, leaves the site and comes back in another tab. PostHog holds
 * events and recordings back for a few seconds but sends them as a page is
 * left, so once it has started in the new tab, everything before is out.
 */
const lookAround = async (page: Page, visitor: Visitor) => {
  await read(page, visitor, "/");
  await read(page, visitor, "/privacy");
  await page.goto("about:blank");
  await visitor.openTab("/support");
};

const names = (visitor: Visitor) =>
  visitor.postHogEvents().map(({ event }) => event);

test("a page opens and shows its content", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveTitle(/Fitme/u);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("contentinfo")).toBeVisible();
});

test("before any choice, PostHog sends no events or recordings", async ({
  page,
  visitor,
}) => {
  await lookAround(page, visitor);

  expect(names(visitor)).toEqual([]);
});

// Proves the test above can fail: the same visit, by someone PostHog already
// holds a consent for, is seen here. A key that didn't reach the build, or
// PostHog taking the browser for a bot, fails this one.
test("a Visitor who accepted earlier is counted and recorded", async ({
  page,
  visitor,
}) => {
  await visitor.store({
    localStorage: { __ph_opt_in_out_phc_madeup: "1" },
  });
  await lookAround(page, visitor);

  expect(names(visitor)).toEqual(
    expect.arrayContaining(["$pageview", "$$heatmap", "$snapshot"])
  );
});
