import type { RequiredEnv } from "@fitme/observability/node";

/**
 * What a production deployment can't serve tools without; `src/app.ts`
 * reports each one missing at startup (`reportMissingEnv`).
 */
export const REQUIRED_ENV: readonly RequiredEnv[] = [
  "CLERK_SECRET_KEY",
  "CLERK_PUBLISHABLE_KEY",
  "FITME_DATABASE_URL",
  // The Blob store holding the Library's bundle (ADR 0022): without it
  // list_exercises and get_exercise answer "Library unavailable", and so does
  // every Plan write carrying Exercise slugs.
  "BLOB_STORE_ID",
  // The Library's media URLs (thumbnails, videos) are on this project.
  "SUPABASE_URL",
];
