// What a Visitor answered in Cookiebot, the banner before ours (FIT-1433, ADR
// 0037): a rejection becomes their Cookie choice, an acceptance is asked for
// again.
import { expect } from "playwright/test";
import type { BrowserContext, Page } from "playwright/test";
import { z } from "zod";

import {
  answer,
  banner,
  browse,
  choice,
  gtmRequests,
  ids,
  names,
  optIns,
  postHogCookies,
  postHogEntries,
  STORAGE_KEY,
  storedChoice,
} from "./cookies.mts";
import { test } from "./visitor.mts";

test.use({ cookieBanner: true });

const DAY_MS = 24 * 60 * 60 * 1000;

const timeAgo = (days: number) => Date.now() - days * DAY_MS;

/** Cookiebot's cookie the way its script writes it. */
const cookiebot = (
  statistics: boolean,
  {
    at = timeAgo(100),
    method = "explicit",
    stamp = "bWFkZXVw==",
  }: { at?: number | string; method?: string; stamp?: string } = {}
) => ({
  CookieConsent: `{stamp:%27${stamp}%27%2Cnecessary:true%2Cpreferences:${statistics}%2Cstatistics:${statistics}%2Cmarketing:${statistics}%2Cmethod:%27${method}%27%2Cver:1%2Cutc:${at}%2Cregion:%27es%27}`,
});

const KNOWN_ID = "019b0000-0000-7000-8000-000000000001";

const identity = JSON.stringify({
  $device_id: KNOWN_ID,
  $user_state: "anonymous",
  distinct_id: KNOWN_ID,
});

/** What PostHog keeps after an acceptance in Cookiebot. */
const accepted = {
  cookies: { ph_phc_madeup_posthog: encodeURIComponent(identity) },
  localStorage: {
    __ph_opt_in_out_phc_madeup: "1",
    ph_phc_madeup_posthog: identity,
  },
};

/** And after a rejection. */
const refused = (at?: number) => ({
  __ph_opt_in_out_phc_madeup: "0",
  ...(at === undefined
    ? undefined
    : { __ph_opt_in_out_phc_madeup_out_at: String(at) }),
});

const storedRejection = (at: number) =>
  JSON.stringify({
    analytics: "denied",
    at: new Date(at).toISOString(),
    version: 1,
  });

const cookiebotCookies = async (context: BrowserContext) => {
  const cookies = await context.cookies();

  return cookies.filter(({ name }) => name === "CookieConsent");
};

const RejectionSchema = z.strictObject({
  analytics: z.literal("denied"),
  at: z.iso.datetime(),
  version: z.literal(1),
});

/** The day it was carried over, for a rejection with no date of its own. */
const expectRejectedNow = async (page: Page, since: number) => {
  const stored = RejectionSchema.parse(
    JSON.parse((await storedChoice(page)) ?? "null")
  );

  expect(Date.parse(stored.at)).toBeGreaterThanOrEqual(since);
  expect(Date.parse(stored.at)).toBeLessThanOrEqual(Date.now());
};

const rejectedAt = timeAgo(100);
const later = timeAgo(50);

const rejections = {
  "in Cookiebot's cookie": {
    cookies: cookiebot(false, { at: rejectedAt }),
  },
  "in PostHog's stored refusal": {
    localStorage: refused(rejectedAt),
  },
  "in both, PostHog told later": {
    cookies: cookiebot(false, { at: rejectedAt }),
    localStorage: refused(later),
  },
  "in the cookie, though PostHog holds an acceptance": {
    cookies: { ...accepted.cookies, ...cookiebot(false, { at: rejectedAt }) },
    localStorage: accepted.localStorage,
  },
  "in PostHog, though the cookie holds an acceptance": {
    cookies: cookiebot(true, { at: later }),
    localStorage: refused(rejectedAt),
  },
  "in both, dated by PostHog only": {
    cookies: { CookieConsent: "0" },
    localStorage: refused(rejectedAt),
  },
};

for (const [name, stored] of Object.entries(rejections)) {
  test(`a rejection ${name} carries over with its date`, async ({
    context,
    page,
    visitor,
  }) => {
    await visitor.store(stored);
    await visitor.open(page, "/support");

    expect(await storedChoice(page)).toBe(storedRejection(rejectedAt));
    await expect(banner(page)).toHaveCount(0);
    expect(await cookiebotCookies(context)).toEqual([]);

    // It holds, and counts them like any other rejection
    await visitor.open(page, "/");
    await expect(banner(page)).toHaveCount(0);
    await browse(page);
    await page.goto("about:blank");
    const tab = await visitor.openTab("/creators");
    expect(await storedChoice(tab)).toBe(storedRejection(rejectedAt));
    expect(names(visitor)).toContain("$pageview");
    expect(names(visitor)).not.toContain("$snapshot");
    expect(ids(visitor)).toEqual(["$posthog_cookieless"]);
    expect(gtmRequests(visitor)).toEqual([]);
    expect(await postHogCookies(context)).toEqual([]);
    expect(await postHogEntries(tab)).toEqual(["__ph_opt_in_out_phc_madeup"]);
  });
}

const undated = {
  "an old cookie, which has none": { cookies: { CookieConsent: "0" } },
  "a date that isn't one": { cookies: cookiebot(false, { at: "null" }) },
  "a date no calendar has": { cookies: cookiebot(false, { at: "1e+99" }) },
  "a date that's yet to come": {
    cookies: cookiebot(false, { at: timeAgo(-30) }),
  },
  "a refusal PostHog didn't date": { localStorage: refused() },
};

for (const [name, stored] of Object.entries(undated)) {
  test(`a rejection takes today's date: ${name}`, async ({ page, visitor }) => {
    const before = Date.now();
    await visitor.store(stored);
    await visitor.open(page, "/support");

    await expectRejectedNow(page, before);
    await expect(banner(page)).toHaveCount(0);
  });
}

const noAnswer = {
  "a rejection over 12 months old": {
    cookies: cookiebot(false, { at: timeAgo(367) }),
  },
  "a refusal PostHog stored over 12 months ago": {
    localStorage: refused(timeAgo(367)),
  },
  "an acceptance": {
    cookies: { ...accepted.cookies, ...cookiebot(true) },
    localStorage: accepted.localStorage,
  },
  "an acceptance after a refusal": {
    cookies: { ...accepted.cookies, ...cookiebot(true) },
    localStorage: {
      ...refused(rejectedAt),
      ...accepted.localStorage,
    },
  },
  "consent Cookiebot implied": {
    cookies: {
      ...accepted.cookies,
      ...cookiebot(true, { method: "implied", stamp: "-1" }),
    },
    localStorage: accepted.localStorage,
  },
  "consent implied by an old cookie": {
    cookies: { ...accepted.cookies, CookieConsent: "-1" },
    localStorage: accepted.localStorage,
  },
  "a cookie with no answer yet": { cookies: { CookieConsent: "-2" } },
  "an empty cookie": { cookies: { CookieConsent: "" } },
  "a cookie cut short": {
    cookies: {
      CookieConsent: cookiebot(false).CookieConsent.slice(0, -20),
    },
  },
  "a cookie that can't be decoded": {
    cookies: { CookieConsent: "%E0%A4%A" },
  },
  "a cookie with something else in it": {
    cookies: { CookieConsent: "null" },
  },
};

for (const [name, stored] of Object.entries(noAnswer)) {
  test(`${name} shows the banner, and nothing is sent before the answer`, async ({
    context,
    page,
    visitor,
  }) => {
    await visitor.store(stored);
    const errors: Error[] = [];
    page.on("pageerror", (error) => errors.push(error));
    await visitor.open(page, "/");

    await expect(banner(page)).toBeVisible();
    expect(await cookiebotCookies(context)).toEqual([]);
    expect(await postHogCookies(context)).toEqual([]);
    expect(await postHogEntries(page)).toEqual([]);

    await browse(page);
    await page.goto("about:blank");
    const tab = await visitor.openTab("/creators");
    await expect(banner(tab)).toBeVisible();
    expect(await storedChoice(tab)).toBeNull();
    expect(names(visitor)).toEqual([]);
    expect(gtmRequests(visitor)).toEqual([]);
    expect(errors).toEqual([]);

    // Nothing is left of who they were to PostHog
    await answer(tab, "Accept");
    await expect.poll(() => optIns(visitor)).toHaveLength(1);
    expect(JSON.stringify(visitor.postHogEvents())).not.toContain(KNOWN_ID);
  });
}

for (const analytics of ["denied", "granted"] as const) {
  test(`our own Cookie choice stays ${analytics}, whatever is left`, async ({
    context,
    page,
    visitor,
  }) => {
    const ours = choice(analytics);
    await visitor.store({
      cookies: cookiebot(analytics === "denied"),
      localStorage: {
        ...ours,
        ...(analytics === "denied"
          ? accepted.localStorage
          : refused(rejectedAt)),
      },
    });
    await visitor.open(page, "/support");

    expect(await storedChoice(page)).toBe(ours[STORAGE_KEY]);
    await expect(banner(page)).toHaveCount(0);
    expect(await cookiebotCookies(context)).toEqual([]);
  });
}

// PostHog holds a refusal after our own Reject too, dated on every page load
const runOut = {
  "a rejection of ours that ran out": choice("denied", { days: 367 }),
  "a rejection of an older version of ours": choice("denied", { version: 0 }),
};

for (const [name, ours] of Object.entries(runOut)) {
  test(`${name} isn't brought back by PostHog's refusal`, async ({
    page,
    visitor,
  }) => {
    await visitor.store({ localStorage: { ...ours, ...refused(timeAgo(1)) } });
    await visitor.open(page, "/support");

    await expect(banner(page)).toBeVisible();
  });
}

test("with storage blocked, a rejection holds until the next page load", async ({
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
  await visitor.store({ cookies: cookiebot(false) });
  await visitor.open(page, "/support");
  await expect(banner(page)).toHaveCount(0);
  expect(await cookiebotCookies(context)).toEqual([]);

  await visitor.open(page, "/support");
  await expect(banner(page)).toBeVisible();
});

test.describe("with the flag off", () => {
  test.use({ cookieBanner: false });

  test("Cookiebot's answer is left alone", async ({
    context,
    page,
    visitor,
  }) => {
    await visitor.store({
      cookies: cookiebot(false),
      localStorage: refused(rejectedAt),
    });
    await visitor.open(page, "/support");

    expect(await cookiebotCookies(context)).toHaveLength(1);
    expect(await storedChoice(page)).toBeNull();
  });
});
