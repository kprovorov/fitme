// PostHog follows Cookiebot's statistics consent (FIT-1079): accepted opts
// PostHog in (an id on the device, replay), declined opts it out (counted
// cookieless), and no choice yet, or no Cookiebot at all, changes nothing.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  followCookiebotConsent,
  statisticsConsentOf,
} from "../lib/cookie-consent.ts";
import type { Cookiebot, CookieConsentTarget } from "../lib/cookie-consent.ts";

type ExplicitConsent = "denied" | "granted" | "pending";

/** A stand-in for posthog-js, recording each consent call it gets. */
const fakePosthog = (initial: ExplicitConsent = "pending") => {
  let status = initial;
  const calls: string[] = [];

  const target: CookieConsentTarget = {
    get_explicit_consent_status: () => status,
    opt_in_capturing: () => {
      calls.push("opt_in");
      status = "granted";
    },
    opt_out_capturing: () => {
      calls.push("opt_out");
      status = "denied";
    },
  };

  return { calls, target };
};

type CookiebotWindow = EventTarget & { Cookiebot?: Cookiebot };

const fakeWindow = (cookiebot?: Cookiebot): CookiebotWindow =>
  Object.assign(new EventTarget(), { Cookiebot: cookiebot });

const answered = (statistics: boolean): Cookiebot => ({
  consent: { statistics },
  hasResponse: true,
});

const unanswered: Cookiebot = {
  consent: { statistics: false },
  hasResponse: false,
};

void test("statistics accepted is granted", () => {
  assert.equal(statisticsConsentOf(answered(true)), "granted");
});

void test("statistics declined is denied", () => {
  assert.equal(statisticsConsentOf(answered(false)), "denied");
});

void test("no choice yet is pending, though Cookiebot says statistics is off", () => {
  assert.equal(statisticsConsentOf(unanswered), "pending");
});

void test("no Cookiebot, or one still loading its consent, is pending", () => {
  assert.equal(statisticsConsentOf(undefined), "pending");
  assert.equal(statisticsConsentOf({}), "pending");
  assert.equal(statisticsConsentOf({ hasResponse: true }), "pending");
});

void test("a choice Cookiebot already has is applied at once", () => {
  const accepted = fakePosthog();
  followCookiebotConsent(fakeWindow(answered(true)), accepted.target);
  assert.deepEqual(accepted.calls, ["opt_in"]);

  const declined = fakePosthog();
  followCookiebotConsent(fakeWindow(answered(false)), declined.target);
  assert.deepEqual(declined.calls, ["opt_out"]);
});

void test("before a choice, or without Cookiebot, PostHog is left alone", () => {
  const before = fakePosthog();
  followCookiebotConsent(fakeWindow(unanswered), before.target);
  assert.deepEqual(before.calls, []);

  const blocked = fakePosthog();
  followCookiebotConsent(fakeWindow(), blocked.target);
  assert.deepEqual(blocked.calls, []);
});

void test("a choice made later follows Cookiebot's events", () => {
  const cookiebot: Cookiebot = { ...unanswered };
  const window = fakeWindow(cookiebot);
  const posthog = fakePosthog();
  followCookiebotConsent(window, posthog.target);

  Object.assign(cookiebot, answered(true));
  window.dispatchEvent(new Event("CookiebotOnAccept"));
  assert.deepEqual(posthog.calls, ["opt_in"]);

  // Changing the choice takes effect without a reload
  Object.assign(cookiebot, answered(false));
  window.dispatchEvent(new Event("CookiebotOnDecline"));
  assert.deepEqual(posthog.calls, ["opt_in", "opt_out"]);

  Object.assign(cookiebot, answered(true));
  window.dispatchEvent(new Event("CookiebotOnAccept"));
  assert.deepEqual(posthog.calls, ["opt_in", "opt_out", "opt_in"]);
});

void test("Cookiebot loading after PostHog applies the choice once it's ready", () => {
  const window = fakeWindow();
  const posthog = fakePosthog();
  followCookiebotConsent(window, posthog.target);

  window.Cookiebot = answered(false);
  window.dispatchEvent(new Event("CookiebotOnConsentReady"));
  window.dispatchEvent(new Event("CookiebotOnDecline"));
  assert.deepEqual(posthog.calls, ["opt_out"]);
});

void test("a choice PostHog already holds isn't applied again", () => {
  // Cookiebot re-fires its event on every page load for an earlier choice,
  // and a repeated opt-in would reset a cookieless visitor's state
  const granted = fakePosthog("granted");
  const window = fakeWindow(answered(true));
  followCookiebotConsent(window, granted.target);
  window.dispatchEvent(new Event("CookiebotOnConsentReady"));
  window.dispatchEvent(new Event("CookiebotOnAccept"));
  assert.deepEqual(granted.calls, []);

  const denied = fakePosthog("denied");
  followCookiebotConsent(fakeWindow(answered(false)), denied.target);
  assert.deepEqual(denied.calls, []);
});

void test("an event on another target, or after stopping, changes nothing", () => {
  const cookiebot: Cookiebot = { ...unanswered };
  const window = fakeWindow(cookiebot);
  const posthog = fakePosthog();
  const stop = followCookiebotConsent(window, posthog.target);

  Object.assign(cookiebot, answered(true));
  new EventTarget().dispatchEvent(new Event("CookiebotOnAccept"));
  assert.deepEqual(posthog.calls, []);

  stop();
  window.dispatchEvent(new Event("CookiebotOnAccept"));
  assert.deepEqual(posthog.calls, []);
});
