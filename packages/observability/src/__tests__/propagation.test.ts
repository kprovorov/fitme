import { describe, expect, it } from "vitest";

import { tracePropagationTargets } from "../index";

// How Sentry applies the list: a URL gets trace headers when any target matches
const propagatesTo = (url: string) =>
  tracePropagationTargets.some((target) => target.test(url));

describe("trace header propagation", () => {
  it.each([
    "https://api.fitmeproject.com/v1/client-config",
    "https://app.fitmeproject.com/dashboard",
    "https://arnold.fitmeproject.com/eve/v1/session",
    "https://mcp.fitmeproject.com/",
    "https://webhooks.fitmeproject.com/clerk",
    "http://localhost:3003/v1/arnold/models",
    "http://127.0.0.1:3005/eve/v1/health",
    "/api/plans",
  ])("propagates to %s", (url) => {
    expect(propagatesTo(url)).toBeTruthy();
  });

  it.each([
    "https://clerk.fitmeproject.com/v1/client",
    // Arnold's pre-rename domain, retired once old builds were cut off
    "https://coach.fitmeproject.com/eve/v1/session",
    // The Library API's pre-rename domain, retired once old builds were cut off
    "https://exercises.fitmeproject.com/exercises?limit=20",
    // The Library API, gone with the Legacy Library (ADR 0030)
    "https://library.fitmeproject.com/exercises?slugs=bench-press",
    "https://accounts.fitmeproject.com/sign-in",
    "https://fitmeproject.com/",
    "https://api.clerk.com/v1/users",
    "https://api.revenuecat.com/v1/subscribers/user_1",
    "https://abcdefgh.supabase.co/rest/v1/plans",
    // PostHog: the US ingestion host the mobile app posts to, and the US app
    // host the webhooks app deletes persons through
    "https://us.i.posthog.com/batch/",
    "https://us.posthog.com/api/projects/1/persons/bulk_delete/",
    "https://api.fitmeproject.com.evil.example/",
    "https://arnold.fitmeproject.com.evil.example/",
    "https://arnoldfitmeproject.com/",
    "https://evil-arnold.fitmeproject.com/",
    "https://evil.example/?next=https://api.fitmeproject.com",
    "http://localhost.evil.example/",
    "//evil.example/path",
  ])("does not propagate to %s", (url) => {
    expect(propagatesTo(url)).toBeFalsy();
  });
});
