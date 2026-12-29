// Our own cookie banner (FIT-1429, ADR 0037): it asks a Visitor for their
// Cookie choice and remembers it for 12 months.
import { expect } from "playwright/test";
import { z } from "zod";

import {
  banner,
  blockStorage,
  daysAgo,
  STORAGE_KEY,
  storedChoice,
} from "./cookies.mts";
import { test } from "./visitor.mts";

// Its entrance would move it while it's measured
test.use({ contextOptions: { reducedMotion: "reduce" } });

/** One of each kind of page, a missing one too. */
const PAGES = [
  "/",
  "/privacy",
  "/blog",
  "/blog/ai-workout-planners-vs-fixed-programs-which-helps-you-track-and-adapt-progress",
  "/plugins",
  "/mcp",
  "/creators",
  "/with/testmike",
  "/no-such-page",
];

for (const address of PAGES) {
  test(`a first visit to ${address} shows the banner`, async ({
    page,
    visitor,
  }) => {
    await visitor.open(page, address);

    await expect(banner(page)).toBeInViewport({ ratio: 1 });
  });
}

test("the banner says what each answer does, word for word", async ({
  page,
  visitor,
}) => {
  await visitor.open(page, "/");

  await expect(banner(page).getByRole("paragraph")).toHaveText(
    "If you accept, we use cookies to recognize you when you come back and record your visit. If you reject, we only measure how the site is used, without cookies. Privacy Policy"
  );
  // No close button: these are all its controls
  await expect(banner(page).getByRole("button")).toHaveText([
    "Reject",
    "Accept",
  ]);
  await expect(banner(page).getByRole("link")).toHaveText(["Privacy Policy"]);
});

/** The entry, and nothing else in it. */
const StoredSchema = z.strictObject({
  analytics: z.enum(["denied", "granted"]),
  at: z.iso.datetime(),
  version: z.number(),
});

const answers = [
  { button: "Reject", analytics: "denied" },
  { button: "Accept", analytics: "granted" },
] as const;

for (const { analytics, button } of answers) {
  test(`${button} closes the banner for good and stores the choice`, async ({
    page,
    visitor,
  }) => {
    await visitor.open(page, "/");
    const before = Date.now();
    await banner(page).getByRole("button", { name: button }).click();
    await expect(banner(page)).toHaveCount(0);

    const stored = StoredSchema.parse(
      JSON.parse((await storedChoice(page)) ?? "null")
    );

    expect(stored).toMatchObject({ analytics, version: 1 });
    expect(Date.parse(stored.at)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(stored.at)).toBeLessThanOrEqual(Date.now());

    // On the next page, after a reload and in another tab
    await page.getByRole("contentinfo").getByText("Support").click();
    await page.waitForURL("**/support");
    await expect(banner(page)).toHaveCount(0);
    await visitor.open(page, "/support");
    await expect(banner(page)).toHaveCount(0);
    const tab = await visitor.openTab("/");
    await expect(banner(tab)).toHaveCount(0);
  });
}

test("scrolling and changing page don't answer it", async ({
  page,
  visitor,
}) => {
  await visitor.open(page, "/");
  await page.mouse.wheel(0, 2000);
  await banner(page).getByRole("link", { name: "Privacy Policy" }).click();
  await page.waitForURL("**/privacy");

  await expect(banner(page)).toBeVisible();
  await visitor.open(page, "/privacy");
  await expect(banner(page)).toBeVisible();
  expect(await storedChoice(page)).toBeNull();
});

const choice = (
  over: { analytics?: string; at?: string; version?: number } = {}
) =>
  JSON.stringify({ analytics: "granted", at: daysAgo(1), version: 1, ...over });

const askAgain = {
  "a choice over 12 months old": choice({ at: daysAgo(367) }),
  "a choice from an older version": choice({ version: 0 }),
  "a choice dated in the future": choice({ at: daysAgo(-30) }),
  "a choice with no readable date": choice({ at: "yesterday" }),
  "an answer that isn't one": choice({ analytics: "maybe" }),
  "an empty entry": "",
  "a list": "[]",
  "text that isn't JSON": "{granted",
};

for (const [name, stored] of Object.entries(askAgain)) {
  test(`${name} shows the banner again`, async ({ page, visitor }) => {
    await visitor.store({ localStorage: { [STORAGE_KEY]: stored } });
    await visitor.open(page, "/support");

    await expect(banner(page)).toBeVisible();
  });
}

/** Notes on <html> the moment the banner is anywhere on a page. */
const watchForBanner = () => {
  new MutationObserver(() => {
    const root = document.documentElement;

    if (root?.querySelector("[aria-label='Cookies on Fitme']")) {
      root.dataset.sawBanner = "true";
    }
  }).observe(document, { childList: true, subtree: true });
};

test("a Visitor who already answered never sees the banner flash", async ({
  context,
  page,
  visitor,
}) => {
  await visitor.store({
    localStorage: {
      [STORAGE_KEY]: choice({ analytics: "denied", at: daysAgo(364) }),
    },
  });
  await context.addInitScript(watchForBanner);

  for (const address of ["/", "/support"]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- One tab opens them in turn.
    await visitor.open(page, address);
    // oxlint-disable-next-line eslint/no-await-in-loop
    await expect(page.locator("html[data-saw-banner]")).toHaveCount(0);
  }
});

// Proves the test above can fail
test("a banner that showed is noticed", async ({ context, page, visitor }) => {
  await context.addInitScript(watchForBanner);
  await visitor.open(page, "/support");

  await expect(page.locator("html[data-saw-banner]")).toHaveCount(1);
});

test("pages are prerendered, without the banner", async ({ request }) => {
  const response = await request.get("/");

  // Only a page made at build time carries it
  expect(response.headers()["x-nextjs-prerender"]).toContain("1");
  expect(await response.text()).not.toContain("Cookies on Fitme");
});

for (const { button } of answers) {
  test(`with storage blocked, ${button} holds until the next page load`, async ({
    context,
    page,
    visitor,
  }) => {
    await blockStorage(context);
    await visitor.open(page, "/");
    await banner(page).getByRole("button", { name: button }).click();
    await expect(banner(page)).toHaveCount(0);

    await page.getByRole("contentinfo").getByText("Support").click();
    await page.waitForURL("**/support");
    await expect(banner(page)).toHaveCount(0);

    await visitor.open(page, "/support");
    await expect(banner(page)).toBeVisible();
  });
}

const PHONE = { height: 568, width: 320 };

const DESKTOP = { height: 800, width: 1280 };

/** A phone on its side, and a 1280 px wide window zoomed to 400%. */
const SHORT = [
  { height: 320, width: 568 },
  { height: 256, width: 320 },
];

for (const viewport of [PHONE, DESKTOP]) {
  test.describe(`at ${viewport.width} px`, () => {
    test.use({ viewport });

    test("the whole banner fits, with two buttons alike", async ({
      page,
      visitor,
    }) => {
      await visitor.open(page, "/");
      await expect(banner(page)).toBeInViewport({ ratio: 1 });

      // Nothing to scroll inside it, or sideways on the page
      const hidden = await banner(page).evaluate((element) => ({
        inside: element.scrollHeight - element.clientHeight,
        sideways:
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      }));

      expect(hidden).toEqual({ inside: 0, sideways: 0 });

      const [reject, accept] = await banner(page)
        .getByRole("button")
        .evaluateAll((buttons) =>
          buttons.map((button) => {
            const { height, width, y } = button.getBoundingClientRect();
            const style = getComputedStyle(button);

            return {
              height,
              style: Object.fromEntries(
                [...style].map((name) => [name, style.getPropertyValue(name)])
              ),
              width,
              y,
            };
          })
        );

      expect(reject).toBeDefined();
      expect(accept).toEqual(reject);
    });

    test("the buttons are beside the text, or under it on a phone", async ({
      page,
      visitor,
    }) => {
      await visitor.open(page, "/");
      const text = await banner(page).getByRole("paragraph").boundingBox();

      const button = await banner(page)
        .getByRole("button", { name: "Reject" })
        .boundingBox();

      if (text === null || button === null) {
        throw new Error("The banner isn't on the page");
      }

      const isBeside =
        button.x >= text.x + text.width && button.y < text.y + text.height;

      const isUnder = button.y >= text.y + text.height;

      expect({ isBeside, isUnder }).toEqual({
        isBeside: viewport === DESKTOP,
        isUnder: viewport === PHONE,
      });
    });

    test("the page behind it can be scrolled, read to its end and used", async ({
      page,
      visitor,
    }) => {
      await visitor.open(page, "/support");
      await page.mouse.move(viewport.width / 2, 100);
      await page.mouse.wheel(0, 100_000);
      // The last line of every page
      const lastLine = page.getByText("Made for your next workout");
      await expect(lastLine).toBeInViewport({ ratio: 1 });
      const line = await lastLine.boundingBox();
      const bar = await banner(page).boundingBox();
      expect(line && bar && line.y + line.height <= bar.y).toBe(true);

      await page
        .getByRole("contentinfo")
        .getByRole("link", { name: "Privacy" })
        .click();
      await page.waitForURL("**/privacy");
    });
  });
}

for (const viewport of [PHONE, { height: 1024, width: 768 }]) {
  test.describe(`on a ${viewport.width} px touch screen`, () => {
    test.use({ hasTouch: true, isMobile: true, viewport });

    test("the buttons are tall enough for a finger", async ({
      page,
      visitor,
    }) => {
      await visitor.open(page, "/");

      for (const { button } of answers) {
        // oxlint-disable-next-line eslint/no-await-in-loop
        const box = await banner(page)
          .getByRole("button", { name: button })
          .boundingBox();

        expect(box?.height).toBeGreaterThanOrEqual(44);
      }
    });
  });
}

for (const viewport of [PHONE, DESKTOP, ...SHORT]) {
  test.describe(`at ${viewport.width} × ${viewport.height} px`, () => {
    test.use({ viewport });

    test("no control is focused behind it", async ({ page, visitor }) => {
      await visitor.open(page, "/");
      const behind: string[] = [];
      let focused = 0;

      // Every control on the page, once: until focus leaves the document
      for (;;) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- One key at a time.
        await page.keyboard.press("Tab");

        // oxlint-disable-next-line eslint/no-await-in-loop
        const control = await page.evaluate(() => {
          const active = document.activeElement;

          const bar = document.querySelector(
            "section[aria-label='Cookies on Fitme']"
          );

          if (active === null || active === document.body || bar === null) {
            return null;
          }

          return {
            // A page scrolls by whole pixels, so a part of one doesn't count
            isBehind:
              !bar.contains(active) &&
              active.getBoundingClientRect().bottom -
                bar.getBoundingClientRect().top >=
                1,
            name: active.textContent || active.getAttribute("aria-label"),
          };
        });

        if (control === null) {
          break;
        }

        focused += 1;

        if (control.isBehind) {
          behind.push(control.name ?? "unnamed");
        }
      }

      expect(focused).toBeGreaterThan(20);
      expect(behind).toEqual([]);
    });
  });
}

test("a control focused before the banner shows is moved clear of it", async ({
  page,
}) => {
  // The page's scripts are held back: it shows, and works, before they run
  const scripts = "**/_next/static/**/*.js*";
  await page.route(scripts, () => {});
  await page.goto("/", { waitUntil: "commit" });
  const control = page.getByRole("main").getByText("See how it works");
  await control.focus();
  const before = await control.boundingBox();
  // Playwright lets every request it still holds go on
  await page.unroute(scripts);
  await expect(banner(page)).toBeVisible();

  const bar = await banner(page).boundingBox();
  // It was where the banner is now
  expect(before && bar && before.y + before.height > bar.y).toBe(true);
  await expect(control).toBeFocused();
  await expect
    .poll(async () => {
      const box = await control.boundingBox();

      return box && bar && box.y + box.height < bar.y + 1;
    })
    .toBe(true);
});

test("the room left for the banner goes with it", async ({ page, visitor }) => {
  const heightOf = () => page.evaluate(() => document.body.scrollHeight);
  await visitor.open(page, "/support");
  const asking = await heightOf();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  // Answered by keyboard: Reject, the first of the two
  await page.keyboard.press("Space");
  await expect(banner(page)).toHaveCount(0);
  expect(await storedChoice(page)).toContain("denied");

  await expect.poll(heightOf).toBeLessThan(asking);

  const footerRoom = await page
    .getByRole("contentinfo")
    .evaluate((footer) => getComputedStyle(footer, "::after").height);

  expect(footerRoom).toBe("0px");
});

test("both buttons work by keyboard, with a visible focus", async ({
  page,
  visitor,
}) => {
  await visitor.open(page, "/");
  // It appeared by itself, so focus stayed where it was
  await expect(page.locator("body")).toBeFocused();

  const focusOf = (name: string) =>
    banner(page)
      .getByRole("button", { name })
      .evaluate((button) => getComputedStyle(button).boxShadow);

  const unfocused = await focusOf("Reject");

  // Early on the page: right after "Skip to content"
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(
    banner(page).getByRole("link", { name: "Privacy Policy" })
  ).toBeFocused();

  for (const { button } of answers) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- One key at a time.
    await page.keyboard.press("Tab");
    // oxlint-disable-next-line eslint/no-await-in-loop
    await expect(
      banner(page).getByRole("button", { name: button })
    ).toBeFocused();
    // oxlint-disable-next-line eslint/no-await-in-loop
    await expect.poll(() => focusOf(button)).not.toBe(unfocused);
  }

  await page.keyboard.press("Enter");
  await expect(banner(page)).toHaveCount(0);
  expect(await storedChoice(page)).toContain("granted");
});

test("with storage full, the answer still closes the banner", async ({
  context,
  page,
  visitor,
}) => {
  await context.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("The quota is exceeded", "QuotaExceededError");
    };
  });
  await visitor.open(page, "/");
  await banner(page).getByRole("button", { name: "Reject" }).click();

  await expect(banner(page)).toHaveCount(0);
});
