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

/** The posthog-js calls consent goes through. */
export interface CookieConsentTarget {
  get_explicit_consent_status: () => "denied" | "granted" | "pending";
  opt_in_capturing: () => void;
  opt_out_capturing: () => void;
}

export type StatisticsConsent = "denied" | "granted" | "pending";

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
 * cookieless counting. Pending changes nothing, so PostHog keeps the choice
 * it stored, or, with none, captures nothing. A choice PostHog already holds
 * isn't applied again, since Cookiebot repeats its event on every page load.
 * Answers a function that stops following.
 */
const followCookiebotConsent = (
  window: EventTarget & { Cookiebot?: Cookiebot },
  posthog: CookieConsentTarget
) => {
  const apply = () => {
    const consent = statisticsConsentOf(window.Cookiebot);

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

  for (const event of COOKIEBOT_EVENTS) {
    window.addEventListener(event, apply);
  }

  // Cookiebot may have read the consent before PostHog started
  apply();

  return () => {
    for (const event of COOKIEBOT_EVENTS) {
      window.removeEventListener(event, apply);
    }
  };
};

export { followCookiebotConsent, statisticsConsentOf };
