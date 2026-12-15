import type { RequiredEnv } from "@fitme/observability/node";

/**
 * What a production deployment can't serve User data without; `src/app.ts`
 * reports each one missing at startup (`reportMissingEnv`). Upstash isn't
 * here: `createApp` already fails at startup in production without it.
 */
export const REQUIRED_ENV: readonly RequiredEnv[] = [
  "CLERK_JWT_KEY",
  "FITME_DATABASE_URL",
  // The new Library's Blob store (ADR 0022): without it every write
  // carrying an Exercise slug answers 503.
  "BLOB_STORE_ID",
  // The new Library's media origin (ADR 0022): without it every Exercise's
  // thumbnail and video URL points at a placeholder project.
  "SUPABASE_URL",
  // WinWinKit's secret key (ADR 0032): without it every Creator code lookup
  // answers 503.
  "WINWINKIT_API_KEY",
  // Clerk's Backend API, where each User's Creator code is kept (ADR 0032):
  // without it every PUT /v1/creator-code answers 503.
  "CLERK_SECRET_KEY",
];
