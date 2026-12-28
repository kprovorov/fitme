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

/**
 * The answer just given, until it's stored: for good in a browser that wouldn't
 * store it, which holds it until the next page load.
 */
let unstored: CookieChoice | null = null;

/** The choice this page runs on: the one PostHog and GTM were last told of. */
let followed: CookieChoice | null = null;

/** A press of "Cookie settings", and the control it was. */
interface CookieSettingsRequest {
  opener: HTMLElement;
}

let request: CookieSettingsRequest | null = null;

const choiceListeners = new Set<() => void>();

const bannerListeners = new Set<() => void>();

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

const callAll = (listeners: ReadonlySet<() => void>) => {
  for (const listener of listeners) {
    listener();
  }
};

/**
 * Whether a page running on `from` has to load again to follow `to`: once an
 * acceptance was withdrawn, since GTM can't be unloaded, and once there's no
 * choice left at all. A later acceptance than the page's own counts too: the one
 * between them was withdrawn, and with it what PostHog knew the Visitor by.
 */
const needsReload = (from: CookieChoice | null, to: CookieChoice | null) =>
  from !== null &&
  (to === null || (from.analytics === "granted" && from.at !== to.at));

/**
 * Closes a banner opened from "Cookie settings" and has the page follow the
 * Cookie choice as it is now. Answers whether the page has to load again.
 */
const follow = () => {
  const previous = followed;
  followed = readCookieChoice();
  request = null;

  if (previous?.at !== followed?.at) {
    callAll(choiceListeners);
  }

  callAll(bannerListeners);

  return needsReload(previous, followed);
};

const followAndReload = () => {
  if (follow()) {
    window.location.reload();
  }
};

const storeAnswer = () => {
  if (unstored === null) {
    return;
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(unstored));
    unstored = null;
  } catch {
    try {
      // Full: the older answer mustn't come back on the next page load
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Blocked, so there's none
    }
  }
};

/**
 * Takes the Visitor's answer: closes the banner, saves the answer, dated now,
 * and has this page and every other open tab follow it, reloading them when an
 * acceptance is withdrawn. The answer they already gave keeps its date.
 */
const saveCookieChoice = (analytics: CookieAnswer) => {
  if (readCookieChoice()?.analytics !== analytics) {
    unstored = {
      analytics,
      at: new Date().toISOString(),
      version: COOKIE_BANNER_VERSION,
    };
  }

  // Storing it is what tells the other tabs, so this one goes first: they find
  // PostHog's consent and identifier already as this answer left them
  const mustReload = follow();
  storeAnswer();

  if (mustReload) {
    window.location.reload();
  }
};

/**
 * Opens the banner for a Visitor who may have answered already, from the
 * control they pressed, which gets focus back once the banner closes.
 */
const openCookieBanner = (opener: HTMLElement) => {
  request = { opener };
  callAll(bannerListeners);
};

/** The press of "Cookie settings" the banner is open for, or `null`. */
const readCookieSettingsRequest = () => request;

const onStorage = ({ key }: StorageEvent) => {
  // No key: everything was cleared
  if (key === STORAGE_KEY || key === null) {
    // Another tab's answer is newer than one this browser wouldn't store
    unstored = null;
    followAndReload();
  }
};

const onPageShow = ({ persisted }: PageTransitionEvent) => {
  // The browser's Back button brought the page back as it was left
  if (persisted) {
    followAndReload();
  }
};

let isWatching = false;

/** Notices answers given while this page wasn't the one being answered. */
const watchOtherPages = () => {
  if (isWatching) {
    return;
  }

  isWatching = true;
  followed = readCookieChoice();
  window.addEventListener("storage", onStorage);
  window.addEventListener("pageshow", onPageShow);
};

const listen = (listeners: Set<() => void>, listener: () => void) => {
  watchOtherPages();
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

/**
 * Calls `listener` after each change of the Cookie choice, made here, in
 * another tab or before the page was brought back; answers a function that
 * stops it.
 */
const onCookieChoiceChange = (listener: () => void) =>
  listen(choiceListeners, listener);

/** The same, and also as the banner is opened from "Cookie settings" or closed. */
const onCookieBannerChange = (listener: () => void) =>
  listen(bannerListeners, listener);

export {
  onCookieBannerChange,
  onCookieChoiceChange,
  openCookieBanner,
  readCookieChoice,
  readCookieSettingsRequest,
  saveCookieChoice,
};
