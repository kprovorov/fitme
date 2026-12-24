"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { COOKIE_SETTINGS_ID, openCookieSettings } from "@/lib/cookie-consent";

/**
 * Reopens Cookiebot's banner, where a visitor changes or withdraws their
 * cookie choice. Cookiebot loads through GTM, so it may still be loading or be
 * blocked; then the button says how to get the banner back instead.
 */
const CookieSettingsButton = () => {
  // Failed tries so far: a new one remounts the message, so a screen reader
  // announces it again
  const [failedTries, setFailedTries] = useState(0);

  return (
    <div
      className="flex scroll-mt-24 flex-col items-start gap-2"
      id={COOKIE_SETTINGS_ID}
    >
      <Button
        onClick={() => {
          const opened = openCookieSettings(window);
          setFailedTries((tries) => (opened ? 0 : tries + 1));
        }}
        size="sm"
        variant="secondary"
      >
        Cookie Settings
      </Button>
      {failedTries > 0 ? (
        <output
          className="text-subhead text-muted-foreground"
          key={failedTries}
        >
          Cookie settings couldn&apos;t load. Clearing this site&apos;s cookies
          in Your browser shows the cookie banner again.
        </output>
      ) : null}
    </div>
  );
};

export { CookieSettingsButton };
