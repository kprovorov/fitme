/**
 * Browser errors the site's Sentry drops (`ignoreErrors`), each one noise no
 * change of ours could fix. Sentry matches a pattern against an exception's
 * value and against `<type>: <value>`, so each is anchored to the whole of one.
 */
export const ignoredBrowserErrors: RegExp[] = [
  // A font load rejecting unawaited (FIT-1244): `FontFace.load()` rejects
  // with this DOMException, which Sentry reports as an `Error` with no stack.
  // The site loads its fonts through next/font's CSS and calls `FontFace`
  // nowhere, so it comes from script it doesn't own (an extension, an
  // injected tag). A failed fetch reads differently in every browser
  // ("Failed to fetch", "Load failed", "NetworkError when attempting to fetch
  // resource.") and still reports.
  /^(?:Error: )?NetworkError: A network error occurred\.$/u,
];

/**
 * Script URLs whose errors Sentry doesn't report (its `denyUrls`, matched
 * against the frame an error was thrown in).
 *
 * PostHog loads its own scripts lazily (web vitals, the recorder, surveys)
 * from its assets host, through the site's `/ingest/static` rewrite
 * (`next.config.ts`). One that fails to load or parse in a visitor's browser,
 * a truncated download or a network that rewrites it, throws a `SyntaxError`
 * at its first character that is nothing the site can fix (FIT-1243). The
 * pattern is the path alone, so it matches both the page's URL for the script
 * and Sentry's `app:///` form of it.
 */
export const ignoredScriptUrls: RegExp[] = [/\/ingest\/static\//u];
