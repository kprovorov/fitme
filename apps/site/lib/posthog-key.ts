/**
 * The key PostHog starts with, or an empty string where it doesn't start: only
 * a production deployment with a key sends product analytics (ADR 0026, the
 * mobile app's rule), so a preview or a local build sends nothing to the
 * production project.
 */
const postHogKey = () =>
  process.env.NEXT_PUBLIC_VERCEL_ENV === "production"
    ? (process.env.NEXT_PUBLIC_POSTHOG_KEY ?? "")
    : "";

/** The entry posthog-js keeps its own consent in, `1` or `0`. */
const postHogConsentEntry = (key: string) => `__ph_opt_in_out_${key}`;

/** The entry next to it with the time of the last refusal, in milliseconds. */
const postHogRefusedAtEntry = (key: string) =>
  `${postHogConsentEntry(key)}_out_at`;

export { postHogConsentEntry, postHogKey, postHogRefusedAtEntry };
