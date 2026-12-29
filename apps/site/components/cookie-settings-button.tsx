"use client";

import { Button } from "@/components/ui/button";
import { openCookieBanner } from "@/lib/cookie-choice";

/**
 * The privacy policy's way to change or withdraw a Cookie choice: opens the
 * cookie banner again.
 */
const CookieSettingsButton = () => (
  <Button
    onClick={(event) => openCookieBanner(event.currentTarget)}
    size="sm"
    variant="secondary"
  >
    Cookie Settings
  </Button>
);

export { CookieSettingsButton };
