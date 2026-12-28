"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { isCookieBannerOn } from "@/lib/cookie-banner-flag";
import {
  onCookieChoiceChange,
  readCookieChoice,
  saveCookieChoice,
} from "@/lib/cookie-choice";

const hasToAsk = () => isCookieBannerOn() && readCookieChoice() === null;

/** The server can't know the answer, so no page is served with the banner. */
const never = () => false;

/**
 * Keeps the end of the page and the focused control clear of the banner while
 * it shows: its height is `--cookie-banner-height` on <html>, which the footer
 * leaves room for and scrolling to a control stops above (app/globals.css).
 */
const leaveRoom = (banner: HTMLElement | null) => {
  if (banner === null) {
    return;
  }

  const { style } = document.documentElement;

  const observer = new ResizeObserver(() => {
    style.setProperty("--cookie-banner-height", `${banner.offsetHeight}px`);
  });

  observer.observe(banner);

  return () => {
    observer.disconnect();
    style.removeProperty("--cookie-banner-height");
  };
};

/**
 * Asks a Visitor with no Cookie choice about cookies (ADR 0037), over the
 * bottom of every page until they answer. It doesn't block the page or take
 * focus. Its text says what each answer does: when a tool or purpose is added,
 * change it and raise `COOKIE_BANNER_VERSION`.
 */
const CookieBanner = () => {
  const isAsking = useSyncExternalStore(onCookieChoiceChange, hasToAsk, never);

  if (!isAsking) {
    return null;
  }

  return (
    <section
      aria-labelledby="cookie-banner-title"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 max-h-[80dvh] overflow-y-auto p-3 transition duration-700 ease-out motion-reduce:transition-none sm:p-8 starting:translate-y-6 starting:opacity-0"
      ref={leaveRoom}
    >
      <Card
        className="pointer-events-auto mx-auto max-w-162"
        raised
        size="sm"
        variant="bordered"
      >
        <div className="flex flex-col gap-2 sm:px-2 sm:pt-2">
          <h2 className="text-headline" id="cookie-banner-title">
            Cookies on Fitme
          </h2>
          <p className="text-footnote text-muted-foreground">
            If you accept, we use PostHog cookies to recognize you when you come
            back and record your visit: the pages you see, your clicks and
            scrolling. Google Tag Manager loads too. If you reject, we only
            count page views, clicks and how fast pages load, without cookies.{" "}
            <Link
              className="text-primary underline underline-offset-2"
              href="/privacy"
            >
              Privacy Policy
            </Link>
          </p>
        </div>
        {/* The same size and style on purpose: neither answer is pushed */}
        <div className="flex gap-3 sm:justify-end sm:px-2 sm:pb-2">
          <Button
            className="min-w-28 flex-1 sm:flex-none"
            onClick={() => saveCookieChoice("denied")}
            size="lg"
            variant="secondary"
          >
            Reject
          </Button>
          <Button
            className="min-w-28 flex-1 sm:flex-none"
            onClick={() => saveCookieChoice("granted")}
            size="lg"
            variant="secondary"
          >
            Accept
          </Button>
        </div>
      </Card>
    </section>
  );
};

export { CookieBanner };
