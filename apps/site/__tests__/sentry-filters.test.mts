// Browser noise the site's Sentry drops (FIT-1244): a font load rejecting with
// the DOMException "NetworkError: A network error occurred." that nothing of
// ours awaits, raised by script the site doesn't own and carrying no stack.
// A failed fetch reads differently in every browser, so those still report.
import assert from "node:assert/strict";
import { test } from "node:test";

import { ignoredBrowserErrors } from "../lib/sentry-filters.ts";

/**
 * Whether Sentry's event filter drops an exception: it matches `ignoreErrors`
 * against the exception's value and against `<type>: <value>`.
 */
const isIgnored = (type: string, value: string): boolean =>
  [value, `${type}: ${value}`].some((message) =>
    ignoredBrowserErrors.some((pattern) => pattern.test(message))
  );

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
