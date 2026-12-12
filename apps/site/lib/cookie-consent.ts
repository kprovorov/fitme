/**
 * The part of Cookiebot's browser API the site reads (`window.Cookiebot`).
 * Cookiebot is the consent banner, loaded by the GTM container; it owns the
 * visitor's choice and the way to change it (`Cookiebot.renew()`).
 */
export interface Cookiebot {
  consent?: { statistics?: boolean };
  /** Whether the visitor has made a choice (Cookiebot's `hasResponse`). */
  hasResponse?: boolean;
}

/** The page Cookiebot lives on: its events and `window.Cookiebot`. */
export type CookiebotWindow = EventTarget & { Cookiebot?: Cookiebot };

/** A consent choice, as Cookiebot's statistics and PostHog both hold it. */
export type StatisticsConsent = "denied" | "granted" | "pending";

/** The posthog-js calls consent goes through. */
export interface CookieConsentTarget {
  clear_opt_in_out_capturing: () => void;
  get_explicit_consent_status: () => StatisticsConsent;
  opt_in_capturing: () => void;
  opt_out_capturing: () => void;
}

/**
 * Cookiebot's events that can carry a new statistics choice: consent read on
 * load (ready, then accept or decline for an earlier choice) and every later
 * change in the banner.
 */
const COOKIEBOT_EVENTS = [
  "CookiebotOnConsentReady",
  "CookiebotOnAccept",
  "CookiebotOnDecline",
] as const;

/** Cookiebot's event for its banner showing. */
const COOKIEBOT_BANNER_SHOWN = "CookiebotOnDialogDisplay";

/**
 * The visitor's statistics consent in Cookiebot. Before a choice Cookiebot
 * reports statistics as off, so only an answered banner counts: no Cookiebot
 * (still loading, or blocked) and no choice yet are both `pending`.
 */
const statisticsConsentOf = (
  cookiebot: Cookiebot | undefined
): StatisticsConsent => {
  const statistics =
    cookiebot?.hasResponse === true ? cookiebot.consent?.statistics : undefined;

  if (statistics === true) {
    return "granted";
  }

  return statistics === false ? "denied" : "pending";
};

/**
 * Has PostHog follow Cookiebot's statistics consent, now and on every later
 * change, without a reload: granted opts in (an id on the device, replay),
 * denied opts out, which PostHog's `cookieless_mode: "on_reject"` turns into
 * cookieless counting. A choice PostHog already holds isn't applied again,
 * since Cookiebot repeats its event on every page load. While Cookiebot hasn't
 * loaded (or never does, behind an ad blocker) PostHog keeps the choice it
 * stored, or, with none, captures nothing; once Cookiebot shows its banner
 * with no answer (its consent expired or was cleared) that stored choice is
 * forgotten, so PostHog captures nothing until the visitor answers again.
 * Answers a function that stops following.
 */
const followCookiebotConsent = (
  page: CookiebotWindow,
  posthog: CookieConsentTarget
) => {
  const apply = () => {
    const consent = statisticsConsentOf(page.Cookiebot);

    if (
      consent === "pending" ||
      consent === posthog.get_explicit_consent_status()
    ) {
      return;
    }

    if (consent === "granted") {
      posthog.opt_in_capturing();
    } else {
      posthog.opt_out_capturing();
    }
  };

  // The banner also shows when the visitor reopens it to change an answer
  // (`Cookiebot.renew()`); that keeps the answer until they pick another
  const forgetUnanswered = () => {
    if (
      page.Cookiebot?.hasResponse === false &&
      posthog.get_explicit_consent_status() !== "pending"
    ) {
      posthog.clear_opt_in_out_capturing();
    }
  };

  for (const event of COOKIEBOT_EVENTS) {
    page.addEventListener(event, apply);
  }

  page.addEventListener(COOKIEBOT_BANNER_SHOWN, forgetUnanswered);
  // Cookiebot may have read the consent before PostHog started
  apply();

  return () => {
    for (const event of COOKIEBOT_EVENTS) {
      page.removeEventListener(event, apply);
    }

    page.removeEventListener(COOKIEBOT_BANNER_SHOWN, forgetUnanswered);
  };
};

export { followCookiebotConsent, statisticsConsentOf };
