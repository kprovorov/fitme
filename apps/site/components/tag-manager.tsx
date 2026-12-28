"use client";

import { GoogleTagManager } from "@next/third-parties/google";
import Script from "next/script";
import { useSyncExternalStore } from "react";

import { isCookieBannerOn } from "@/lib/cookie-banner-flag";
import { onCookieChoiceChange, readCookieChoice } from "@/lib/cookie-choice";

const mayLoad = () =>
  !isCookieBannerOn() || readCookieChoice()?.analytics === "granted";

/** A page served with GTM would contact Google before anyone has answered. */
const never = () => false;

/**
 * Google's own `gtag`, which pushes its `arguments` object: Consent Mode
 * ignores a plain object or a list, so not `GoogleTagManager`'s `dataLayer`.
 */
const CONSENT_MODE = `
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag("consent", "default", {
  ad_personalization: "denied",
  ad_storage: "denied",
  ad_user_data: "denied",
  analytics_storage: "granted"
});`;

/**
 * Loads Google Tag Manager for a Visitor who accepted cookies (ADR 0037): as
 * they accept, or on page load when their Cookie choice says so. It can't be
 * unloaded again. While Cookiebot asks, it loads for everyone, since it's what
 * loads Cookiebot, which sets Consent Mode itself.
 */
const TagManager = () => {
  const shouldLoad = useSyncExternalStore(onCookieChoiceChange, mayLoad, never);

  if (!shouldLoad) {
    return null;
  }

  return (
    <>
      {/* First: scripts run in the order they're rendered here */}
      {isCookieBannerOn() && <Script id="consent-mode">{CONSENT_MODE}</Script>}
      <GoogleTagManager gtmId={process.env.NEXT_PUBLIC_GTM_ID || ""} />
    </>
  );
};

export { TagManager };
