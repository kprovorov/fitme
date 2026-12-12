// PostHog follows Cookiebot's statistics consent (FIT-1079): accepted opts
// PostHog in (an id on the device, replay), declined opts it out (counted
// cookieless), and no choice yet, or no Cookiebot at all, changes nothing.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  followCookiebotConsent,
  openCookieSettings,
  statisticsConsentOf,
} from "../lib/cookie-consent.ts";
import type {
  Cookiebot,
  CookiebotWindow,
  CookieConsentTarget,
  StatisticsConsent,
} from "../lib/cookie-consent.ts";

/** A stand-in for posthog-js, recording each consent call it gets. */
const fakePosthog = (initial: StatisticsConsent = "pending") => {
  let status = initial;
  const calls: string[] = [];

  const target: CookieConsentTarget = {
    clear_opt_in_out_capturing: () => {
      calls.push("clear");
      status = "pending";
    },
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

void test("the banner showing with no answer forgets PostHog's stored choice", () => {
  // Cookiebot's consent expired or was cleared, but PostHog's wasn't
  const window = fakeWindow({ ...unanswered });
  const posthog = fakePosthog("granted");
  followCookiebotConsent(window, posthog.target);
  assert.deepEqual(posthog.calls, []);

  window.dispatchEvent(new Event("CookiebotOnDialogDisplay"));
  assert.deepEqual(posthog.calls, ["clear"]);
});

void test("the banner reopened to change an answer keeps it until a new one", () => {
  const cookiebot = answered(false);
  const window = fakeWindow(cookiebot);
  const posthog = fakePosthog();
  followCookiebotConsent(window, posthog.target);

  window.dispatchEvent(new Event("CookiebotOnDialogDisplay"));
  assert.deepEqual(posthog.calls, ["opt_out"]);

  Object.assign(cookiebot, answered(true));
  window.dispatchEvent(new Event("CookiebotOnAccept"));
  assert.deepEqual(posthog.calls, ["opt_out", "opt_in"]);
});

void test("a first banner, with nothing stored, clears nothing", () => {
  const window = fakeWindow({ ...unanswered });
  const posthog = fakePosthog();
  followCookiebotConsent(window, posthog.target);

  window.dispatchEvent(new Event("CookiebotOnDialogDisplay"));
  assert.deepEqual(posthog.calls, []);
});

void test("consent Cookiebot implies, with no banner, is followed", () => {
  // A region that needs no consent: Cookiebot accepts on the visitor's behalf
  // and never sets hasResponse
  const implied: Cookiebot = {
    consent: { method: "implied", statistics: true },
    hasResponse: false,
  };

  assert.equal(statisticsConsentOf(implied), "granted");

  const window = fakeWindow(implied);
  const posthog = fakePosthog();
  followCookiebotConsent(window, posthog.target);
  window.dispatchEvent(new Event("CookiebotOnDialogDisplay"));
  assert.deepEqual(posthog.calls, ["opt_in"]);
});

void test("cookie settings reopen Cookiebot's banner", () => {
  // The privacy policy's Cookie Settings button (FIT-1064): the way a visitor
  // changes or withdraws their answer
  let renewed = 0;

  const window = fakeWindow({
    ...answered(true),
    renew: () => {
      renewed += 1;
    },
  });

  assert.equal(openCookieSettings(window), true);
  assert.equal(renewed, 1);
});

void test("without Cookiebot, cookie settings open nothing", () => {
  // Still loading, or blocked by an ad blocker
  assert.equal(openCookieSettings(fakeWindow()), false);
  assert.equal(openCookieSettings(fakeWindow(answered(true))), false);
});
