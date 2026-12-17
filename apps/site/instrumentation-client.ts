import { resolveObservabilityConfig, scrubEvent } from "@fitme/observability";
import { browserTracingIntegration, init } from "@sentry/nextjs";
import { posthog } from "posthog-js";

import { followCookiebotConsent } from "@/lib/cookie-consent";
import { ignoredBrowserErrors, ignoredScriptUrls } from "@/lib/sentry-filters";

// Product analytics only from a production deployment with a key (ADR 0026,
// the mobile app's rule): a preview, a local build or one without a key never
// starts PostHog, so nothing reaches the production project from them. A
// posthog-js call made without init does nothing (its warning is debug-only).
const posthogKey = process.env.NEXT_PUBLIC_POSTHOG_KEY ?? "";

if (posthogKey !== "" && process.env.NEXT_PUBLIC_VERCEL_ENV === "production") {
  posthog.init(posthogKey, {
    api_host: "/ingest",
    // Sentry reports the site's errors; PostHog doesn't report them again
    capture_exceptions: false,
    // Nothing is captured or stored until the visitor answers Cookiebot's
    // banner; declining statistics counts them cookieless (the project's
    // cookieless server hash mode is on)
    cookieless_mode: "on_reject",
    // Replay, console logs and heatmaps follow the PostHog project's settings,
    // shared with the app; the privacy policy (/privacy) says all three are
    // on, so update it if one is turned off
    defaults: "2025-05-24",
    ui_host: "https://us.posthog.com",
  });
  // Cookiebot, loaded by GTM, owns the choice: PostHog follows its statistics
  // consent, on load and on every change
  followCookiebotConsent(globalThis.window, posthog);
}

// Browser errors and page-load traces to fitme-site. next.config.ts inlines
// VERCEL_ENV and the commit at build time; without a DSN (local) nothing is
// sent.
const sentryConfig = resolveObservabilityConfig({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  env: {
    VERCEL_ENV: process.env.NEXT_PUBLIC_VERCEL_ENV,
    VERCEL_GIT_COMMIT_SHA: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA,
  },
});

if (sentryConfig.enabled) {
  init({
    beforeSend: scrubEvent,
    // No web vitals (Vercel Speed Insights has them): whatever pageload
    // measurements the SDK still takes are dropped with the rest
    // oxlint-disable-next-line typescript/no-deprecated -- Static trace lifecycle intentionally uses the transaction scrubber.
    beforeSendTransaction: (event) =>
      scrubEvent({ ...event, measurements: {} }),
    // Nothing that could carry User data: no cookies, headers, bodies, query
    // strings (UTM and the like) or user info
    dataCollection: {
      cookies: false,
      httpBodies: [],
      httpHeaders: false,
      urlQueryParams: false,
      userInfo: false,
    },
    // PostHog's own lazily loaded scripts aren't the site's code: an error
    // thrown in one (a download cut short) isn't reported
    denyUrls: ignoredScriptUrls,
    dsn: sentryConfig.dsn,
    environment: sentryConfig.environment,
    // Browser noise from script the site doesn't own
    ignoreErrors: ignoredBrowserErrors,
    integrations: [
      browserTracingIntegration({
        enableLongTask: false,
        webVitals: { ignore: ["cls", "inp", "lcp"] },
      }),
    ],
    release: sentryConfig.release,
    // Whole transactions, not streamed spans, so beforeSendTransaction (the
    // scrubber) sees every one
    traceLifecycle: "static",
    // The site calls no backend of ours, so no request gets trace headers
    tracePropagationTargets: [],
    tracesSampleRate: sentryConfig.tracesSampleRate,
  });
}

export { captureRouterTransitionStart as onRouterTransitionStart } from "@sentry/nextjs";
