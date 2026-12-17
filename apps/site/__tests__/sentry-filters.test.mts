// Browser noise the site's Sentry drops. FIT-1244: a font load rejecting with
// the DOMException "NetworkError: A network error occurred." that nothing of
// ours awaits, raised by script the site doesn't own and carrying no stack.
// A failed fetch reads differently in every browser, so those still report.
// FIT-1243: the scripts PostHog loads itself through the /ingest proxy aren't
// the site's code, so one that fails to load or parse in a visitor's browser
// (a truncated download, a filtering network) isn't reported either.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ignoredBrowserErrors,
  ignoredScriptUrls,
} from "../lib/sentry-filters.ts";

/**
 * Whether Sentry's event filter drops an exception: it matches `ignoreErrors`
 * against the exception's value and against `<type>: <value>`.
 */
const isIgnored = (type: string, value: string): boolean =>
  [value, `${type}: ${value}`].some((message) =>
    ignoredBrowserErrors.some((pattern) => pattern.test(message))
  );

/** Whether Sentry's `denyUrls` drops an error thrown in a script at `url`. */
const isDeniedUrl = (url: string): boolean =>
  ignoredScriptUrls.some((pattern) => pattern.test(url));

void test("drops the network DOMException a font load rejects with", () => {
  assert.equal(
    isIgnored("Error", "NetworkError: A network error occurred."),
    true
  );
});

void test("keeps a failed fetch, in every browser's words", () => {
  assert.equal(isIgnored("TypeError", "Failed to fetch"), false);
  assert.equal(isIgnored("TypeError", "Load failed"), false);
  assert.equal(
    isIgnored("TypeError", "NetworkError when attempting to fetch resource."),
    false
  );
});

void test("keeps an error that only mentions the message", () => {
  assert.equal(
    isIgnored(
      "Error",
      "Copy failed: NetworkError: A network error occurred. (retrying)"
    ),
    false
  );
});

void test("drops errors in PostHog's lazily loaded scripts, as the browser and Sentry name them", () => {
  assert.ok(
    isDeniedUrl(
      "https://fitmeproject.com/ingest/static/1.449.2/web-vitals-with-attribution.js"
    )
  );
  assert.ok(
    isDeniedUrl("app:///ingest/static/1.449.2/web-vitals-with-attribution.js")
  );
  assert.ok(isDeniedUrl("https://fitmeproject.com/ingest/static/recorder.js"));
});

void test("keeps errors in the site's own scripts", () => {
  assert.equal(
    isDeniedUrl("https://fitmeproject.com/_next/static/chunks/app/page.js"),
    false
  );
  assert.equal(isDeniedUrl("app:///_next/static/chunks/main.js"), false);
  assert.equal(isDeniedUrl("https://fitmeproject.com/privacy"), false);
});
