"use client";

import Link from "next/link";
import { useEffect, useRef, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  onCookieBannerChange,
  readCookieChoice,
  readCookieSettingsRequest,
  saveCookieChoice,
} from "@/lib/cookie-choice";

const hasToAsk = () => readCookieChoice() === null;

/** The server can't know the answer, so no page is served with the banner. */
const never = () => false;

const none = () => null;

/** Tall enough for a finger on a phone and any other touch screen. */
const buttonLayout =
  "min-h-11 min-w-24 flex-1 sm:flex-none sm:pointer-fine:min-h-0";

/** Whether any of a control is on screen and below the banner's top edge. */
const isBehind = (control: Element, banner: HTMLElement) => {
  const { bottom, top } = control.getBoundingClientRect();

  return (
    top < window.innerHeight &&
    bottom > window.innerHeight - banner.offsetHeight
  );
};

/**
 * Keeps the end of the page and the focused control clear of the banner while
 * it shows: its height is `--cookie-banner-height` on <html>, which the footer
 * leaves room for and scrolling to a control stops above (app/globals.css). A
 * control focused before the banner showed or grew over it is scrolled clear.
 */
const leaveRoom = (banner: HTMLElement | null) => {
  if (banner === null) {
    return;
  }

  const { style } = document.documentElement;

  const observer = new ResizeObserver(() => {
    style.setProperty("--cookie-banner-height", `${banner.offsetHeight}px`);

    const focused = document.activeElement;

    if (
      focused !== null &&
      focused !== document.body &&
      !banner.contains(focused) &&
      isBehind(focused, banner)
    ) {
      focused.scrollIntoView({ block: "nearest" });
    }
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
 * focus, and on a screen too short for it (zoomed in) it scrolls inside, so
 * some of the page still shows between it and the header. "Cookie settings"
 * opens it again for one who answered; it takes focus then, and gives it back
 * as it closes. Its text says what each answer does and names no tool: only the
 * privacy policy it links to does. When a tool or purpose is added, name it
 * there, keep this text true and raise `COOKIE_BANNER_VERSION`.
 */
const CookieBanner = () => {
  const banner = useRef<HTMLElement>(null);
  const isAsking = useSyncExternalStore(onCookieBannerChange, hasToAsk, never);

  const request = useSyncExternalStore(
    onCookieBannerChange,
    readCookieSettingsRequest,
    none
  );

  const isShown = isAsking || request !== null;

  useEffect(() => (isShown ? leaveRoom(banner.current) : undefined), [isShown]);

  useEffect(() => {
    if (request === null) {
      return;
    }

    banner.current?.focus();

    return () => {
      // Nothing has focus once the control in the banner that had it is gone.
      // A control elsewhere keeps it
      if (document.activeElement === document.body) {
        request.opener.focus();
      }
    };
  }, [request]);

  if (!isShown) {
    return null;
  }

  return (
    <section
      aria-label="Cookies on Fitme"
      className="group pointer-events-none fixed inset-x-0 bottom-0 z-40 max-h-[calc(100dvh-8rem)] overflow-y-auto p-3 outline-hidden transition duration-300 ease-out sm:p-4 starting:opacity-0 motion-safe:starting:translate-y-6"
      ref={banner}
      tabIndex={-1}
    >
      <div className="group-focus-visible:ring-ring rounded-card pointer-events-auto mx-auto max-w-288 group-focus-visible:ring-2">
        <Card
          className="sm:flex-row sm:items-center"
          raised
          size="xs"
          variant="bordered"
        >
          <p className="text-footnote text-muted-foreground sm:flex-1">
            If you accept, we use cookies to recognize you when you come back
            and record your visit. If you reject, we only measure how the site
            is used, without cookies.{" "}
            <Link
              className="text-primary whitespace-nowrap underline underline-offset-2"
              href="/privacy"
            >
              Privacy Policy
            </Link>
          </p>
          {/* The same size and style on purpose: neither answer is pushed */}
          <div className="flex gap-2">
            <Button
              className={buttonLayout}
              onClick={() => saveCookieChoice("denied")}
              variant="secondary"
            >
              Reject
            </Button>
            <Button
              className={buttonLayout}
              onClick={() => saveCookieChoice("granted")}
              variant="secondary"
            >
              Accept
            </Button>
          </div>
        </Card>
      </div>
    </section>
  );
};

export { CookieBanner };
