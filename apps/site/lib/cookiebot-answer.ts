import { postHogConsentEntry, postHogRefusedAtEntry } from "@/lib/posthog-key";

/**
 * What's left of a Visitor's answer to Cookiebot, the banner the site had
 * before its own (ADR 0037): its cookie, and the consent PostHog stored as it
 * followed Cookiebot. Only `lib/cookie-choice.ts` reads it, to carry a
 * rejection over.
 */

const COOKIE_NAME = "CookieConsent";

/** A rejection, with its date as an ISO one, or `null` when that can't be read. */
interface Rejection {
  at: string | null;
}

/** An answer's date, from milliseconds; one that's yet to come is no date. */
const readDate = (stored: unknown) => {
  const milliseconds = Number(stored);

  return milliseconds > 0 && milliseconds <= Date.now()
    ? new Date(milliseconds).toISOString()
    : null;
};

const isRejection = (
  answer: unknown
): answer is { statistics: false; utc?: unknown } =>
  typeof answer === "object" &&
  answer !== null &&
  "statistics" in answer &&
  answer.statistics === false;

/**
 * The rejection one of Cookiebot's cookies holds, or `null`. Decoded, it's a
 * JavaScript object, `{stamp:'…',…,statistics:false,…,utc:1766000000000,…}`,
 * read the way Cookiebot's own script does. `statistics` is the part the site
 * went by, and is `true` for the consent Cookiebot implied as well. An older
 * cookie is a bare number, `0` for a rejection.
 */
const readCookie = (value: string): Rejection | null => {
  try {
    const answer: unknown = JSON.parse(
      decodeURIComponent(value)
        .replaceAll("'", '"')
        .replaceAll(/(?<before>[{,])\s*(?<name>\w+):/gu, '$<before>"$<name>":')
    );

    if (answer === 0) {
      return { at: null };
    }

    return isRejection(answer) ? { at: readDate(answer.utc) } : null;
  } catch {
    // Unreadable, so no answer
    return null;
  }
};

const readCookies = () => {
  try {
    return document.cookie.split(/;\s*/u).flatMap((cookie) => {
      const [name, ...value] = cookie.split("=");

      return name === COOKIE_NAME ? [readCookie(value.join("="))] : [];
    });
  } catch {
    // A browser that blocks cookies
    return [];
  }
};

/**
 * PostHog's stored refusal, or `null`. Its date outlives a later acceptance, so
 * it's only one next to the refusal itself.
 */
const readPostHogRefusal = (key: string): Rejection | null => {
  try {
    return localStorage.getItem(postHogConsentEntry(key)) === "0"
      ? { at: readDate(localStorage.getItem(postHogRefusedAtEntry(key))) }
      : null;
  } catch {
    // A browser that blocks storage
    return null;
  }
};

/**
 * The Visitor's rejection, or `null` when they accepted, had consent implied or
 * never answered. A rejection in either place wins; the cookie's date comes
 * first, since PostHog may have learned of the answer later.
 */
const readCookiebotRejection = (postHogKey: string): Rejection | null => {
  const rejections = [...readCookies(), readPostHogRefusal(postHogKey)].filter(
    (rejection) => rejection !== null
  );

  return rejections.find(({ at }) => at !== null) ?? rejections[0] ?? null;
};

/** Deletes Cookiebot's cookie, the way its own script does. */
const deleteCookiebotCookie = () => {
  try {
    // oxlint-disable-next-line unicorn/no-document-cookie -- The Cookie Store API is asynchronous and not in every browser.
    document.cookie = `${COOKIE_NAME}=; path=/; max-age=0`;
  } catch {
    // Blocked, so there's none
  }
};

export { deleteCookiebotCookie, readCookiebotRejection };
