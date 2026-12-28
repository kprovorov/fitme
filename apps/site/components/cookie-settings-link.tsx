"use client";

import Link from "next/link";

import { isCookieBannerOn } from "@/lib/cookie-banner-flag";
import { openCookieBanner } from "@/lib/cookie-choice";
import { cookieSettingsHref, openCookieSettings } from "@/lib/cookie-consent";

/**
 * The footer's way to change or withdraw a cookie choice, on every page:
 * opens our banner again, or Cookiebot's while that one asks. While Cookiebot is
 * still loading or blocked it's a plain link to the privacy policy's Cookie
 * Settings button, which says how to get the banner back.
 */
const CookieSettingsLink = ({ className }: { className?: string }) => (
  <Link
    className={className}
    href={cookieSettingsHref}
    onClick={(event) => {
      if (isCookieBannerOn()) {
        event.preventDefault();
        openCookieBanner(event.currentTarget);
      } else if (openCookieSettings(window)) {
        event.preventDefault();
      }
    }}
  >
    Cookie settings
  </Link>
);

export { CookieSettingsLink };
