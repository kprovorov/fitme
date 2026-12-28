/**
 * The Cookie choice (GLOSSARY.md, ADR 0037): a Visitor's answer to our cookie
 * banner, kept in their browser for 12 months. This module is the only one that
 * reads or writes it; everything that depends on the answer goes through it.
 */

type CookieAnswer = "denied" | "granted";

/** The stored entry: the answer, its date and the version of the banner. */
interface CookieChoice {
  analytics: CookieAnswer;
  /** When they answered, as an ISO date. */
  at: string;
  version: number;
}

/**
 * The banner's version. It goes up only when the site adds a tool or purpose
 * the banner has to name, which asks every Visitor again; a wording fix keeps
 * it.
 */
const COOKIE_BANNER_VERSION = 1;

const STORAGE_KEY = "fitme.cookie-choice";

/** The choice a browser wouldn't store: it holds until the next page load. */
let unstored: CookieChoice | null = null;

const listeners = new Set<() => void>();

const isCookieChoice = (value: unknown): value is CookieChoice =>
  typeof value === "object" &&
  value !== null &&
  "analytics" in value &&
  (value.analytics === "granted" || value.analytics === "denied") &&
  "at" in value &&
  typeof value.at === "string" &&
  "version" in value &&
  typeof value.version === "number";

/** Under 12 months old. A date that can't be read, or is yet to come, isn't. */
const isCurrent = (at: string) => {
  const answered = new Date(at);
  const expires = new Date(at);
  expires.setUTCFullYear(expires.getUTCFullYear() + 1);
  const now = Date.now();

  return answered.getTime() <= now && now < expires.getTime();
};

const readStored = () => {
  try {
    // A browser that blocks storage throws on `localStorage` itself
    const stored: unknown = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? "null"
    );

    return isCookieChoice(stored) ? stored : null;
  } catch {
    return null;
  }
};

/**
 * The Visitor's Cookie choice, or `null` when they have none: never answered,
 * answered over 12 months ago or an older version of the banner, or stored
 * something that can't be read. In the browser only.
 */
const readCookieChoice = (): CookieChoice | null => {
  const choice = unstored ?? readStored();

  return choice !== null &&
    choice.version >= COOKIE_BANNER_VERSION &&
    isCurrent(choice.at)
    ? choice
    : null;
};

/** Saves the Visitor's answer, dated now, and tells the page. */
const saveCookieChoice = (analytics: CookieAnswer) => {
  const choice: CookieChoice = {
    analytics,
    at: new Date().toISOString(),
    version: COOKIE_BANNER_VERSION,
  };

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(choice));
    unstored = null;
  } catch {
    unstored = choice;
  }

  for (const listener of listeners) {
    listener();
  }
};

/** Calls `listener` after each change on this page; answers a function that stops it. */
const onCookieChoiceChange = (listener: () => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

export { onCookieChoiceChange, readCookieChoice, saveCookieChoice };
