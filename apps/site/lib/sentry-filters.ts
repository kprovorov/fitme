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
