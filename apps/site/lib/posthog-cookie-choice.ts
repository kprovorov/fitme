import { posthog } from "posthog-js";
import type { PostHogConfig } from "posthog-js";

import { onCookieChoiceChange, readCookieChoice } from "@/lib/cookie-choice";

/** The entry posthog-js keeps its own consent in, `1` or `0`: this, then the key. */
const CONSENT_PREFIX = "__ph_opt_in_out_";

/** What PostHog knows a Visitor by, their visit and the tab included. */
const IDENTITY_ENTRY = /^ph_/u;

/** Its own consent too. */
const ANY_ENTRY = /^(?:__)?ph_/u;

/** Whether PostHog's stored consent is already what the Visitor answered. */
const postHogHoldsChoice = (key: string) => {
  const choice = readCookieChoice();

  if (choice === null) {
    return false;
  }

  try {
    return (
      localStorage.getItem(`${CONSENT_PREFIX}${key}`) ===
      (choice.analytics === "granted" ? "1" : "0")
    );
  } catch {
    // A browser that blocks storage: PostHog holds nothing either
    return false;
  }
};

/** Deletes what PostHog keeps in the browser's storage under these names. */
const deletePostHogEntries = (names: RegExp) => {
  for (const name of ["localStorage", "sessionStorage"] as const) {
    try {
      const storage = window[name];

      for (const entry of Object.keys(storage)) {
        if (names.test(entry)) {
          storage.removeItem(entry);
        }
      }
    } catch {
      // Blocked, so there's nothing in it
    }
  }
};

/**
 * Has PostHog follow the Cookie choice, without a reload. Heatmaps, which are
 * on in the PostHog project's settings, and how far a page was scrolled are
 * only for a Visitor who accepted. The opt-in event is the proof of consent, so
 * it carries the version of the banner they accepted; PostHog sends it only
 * when it didn't hold their consent already.
 */
const followCookieChoice = () => {
  const choice = readCookieChoice();
  const isAccepted = choice?.analytics === "granted";

  posthog.set_config({
    capture_heatmaps: isAccepted,
    disable_scroll_properties: !isAccepted,
  });

  if (isAccepted) {
    posthog.opt_in_capturing({
      captureProperties: { cookie_banner_version: choice.version },
    });
  } else if (choice !== null) {
    posthog.opt_out_capturing();
  }
};

/**
 * Follows an answer given since the page started. Accepted in another tab, this
 * one goes on under the identifier PostHog stored there, so both count as one
 * Visitor. That comes first, or PostHog stores this tab's own over it.
 */
const followNewCookieChoice = () => {
  if (
    readCookieChoice()?.analytics === "granted" &&
    posthog.get_explicit_consent_status() === "granted"
  ) {
    posthog.persistence?.load(true);
  }

  followCookieChoice();
};

/**
 * Starts PostHog on the Visitor's Cookie choice (ADR 0037) and has it follow
 * every later answer. With none it sends and stores nothing; accepted, it sets
 * its cookie and records the visit; rejected, it counts without cookies or
 * recordings (`cookieless_mode: "on_reject"`).
 *
 * PostHog's own consent can outlive ours, so one that isn't the Visitor's
 * answer is deleted before PostHog starts, with everything it knew them by.
 */
const startPostHogOnCookieChoice = (
  key: string,
  config: Partial<PostHogConfig>
) => {
  const isSettled = postHogHoldsChoice(key);

  if (!isSettled) {
    deletePostHogEntries(ANY_ENTRY);
  } else if (readCookieChoice()?.analytics === "denied") {
    // Withdrawing leaves the tab's own identifier behind
    deletePostHogEntries(IDENTITY_ENTRY);
  }

  posthog.init(key, {
    ...config,
    // The site has no feature flags, and asking for them sends an identifier,
    // before any answer too
    advanced_disable_feature_flags: true,
  });

  if (!isSettled) {
    // Starting without consent deletes PostHog's cookie but keeps the
    // identifier from it in memory, for a later Accept: a new one replaces it
    posthog.reset(true);
  }

  followCookieChoice();
  onCookieChoiceChange(followNewCookieChoice);
};

export { startPostHogOnCookieChoice };
