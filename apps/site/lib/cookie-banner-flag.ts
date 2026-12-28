declare global {
  interface Window {
    /** Switches our cookie banner on, on a page of the live build: the browser test's. */
    fitmeCookieBanner?: boolean;
  }
}

/**
 * Whether the site asks about cookies with our own banner (ADR 0037) instead
 * of Cookiebot's: on previews and locally, and off on the live site until the
 * switch, which deletes this file. Only a browser can answer, so pages stay
 * static: never call it while rendering on the server.
 */
const isCookieBannerOn = () =>
  process.env.NEXT_PUBLIC_VERCEL_ENV !== "production" ||
  window.fitmeCookieBanner === true;

export { isCookieBannerOn };
