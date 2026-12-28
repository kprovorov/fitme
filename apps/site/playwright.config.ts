import { defineConfig, devices } from "playwright/test";

// The site's browser test (`pnpm site test:browser`): the site built as
// production, served locally and opened in a real browser. The helpers are in
// browser-tests/visitor.mts.
export default defineConfig({
  forbidOnly: Boolean(process.env.CI),
  fullyParallel: true,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  testDir: "browser-tests",
  testMatch: "*.spec.mts",
  // scripts/with-check-lock.sh's cap on the shared machine; Playwright's own
  // default without it
  workers: Number(process.env.FITME_CHECK_WORKERS) || undefined,
  use: {
    ...devices["Desktop Chrome"],
    launchOptions: {
      // The browser finds no host but this machine, so a request the test
      // doesn't catch fails instead of reaching a service
      args: ["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost"],
      // Back can bring a page back as it was left, as it does for a Visitor
      // (in the full Chromium only: browser-tests/back-button.spec.mts)
      ignoreDefaultArgs: ["--disable-back-forward-cache"],
    },
    // A request made by a service worker could go past the test
    serviceWorkers: "block",
    trace: "retain-on-failure",
  },
  webServer: {
    // Built on every run, so it never tests an older build. Port 0 is any free
    // one, so worktrees can run it at the same time.
    command: "next build && next start --port 0",
    // Every value the build could send with is set here: made up, or empty,
    // which a local .env can't change
    env: {
      NEXT_PUBLIC_GTM_ID: "GTM-MADEUP",
      NEXT_PUBLIC_POSTHOG_KEY: "phc_madeup",
      NEXT_PUBLIC_SENTRY_DSN: "",
      PUBLIC_API_URL: "",
      SENTRY_AUTH_TOKEN: "",
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_SHA: "",
    },
    stdout: "pipe",
    timeout: 300_000,
    // Kept in process.env.SITE_PORT, which browser-tests/front.mts reads
    wait: { stdout: /http:\/\/localhost:(?<site_port>\d+)/u },
  },
});
