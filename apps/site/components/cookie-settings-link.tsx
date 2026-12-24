"use client";

import Link from "next/link";

import { cookieSettingsHref, openCookieSettings } from "@/lib/cookie-consent";

/**
 * The footer's way to change or withdraw a cookie choice, on every page:
 * reopens Cookiebot's banner. While Cookiebot is still loading or blocked it's
 * a plain link to the privacy policy's Cookie Settings button, which says how
 * to get the banner back.
 */
const CookieSettingsLink = ({ className }: { className?: string }) => (
  <Link
    className={className}
    href={cookieSettingsHref}
    onClick={(event) => {
      if (openCookieSettings(window)) {
        event.preventDefault();
      }
    }}
  >
    Cookie settings
  </Link>
);

export { CookieSettingsLink };
