"use client";

import { openCookieBanner } from "@/lib/cookie-choice";
import { cn } from "@/lib/utils";

/**
 * The footer's way to change or withdraw a Cookie choice, on every page: opens
 * the cookie banner again. It looks like the links next to it, but it's a
 * button, since it leads nowhere.
 */
const CookieSettingsLink = ({ className }: { className?: string }) => (
  <button
    className={cn("cursor-pointer", className)}
    onClick={(event) => openCookieBanner(event.currentTarget)}
    type="button"
  >
    Cookie settings
  </button>
);

export { CookieSettingsLink };
