import createMDX from "@next/mdx";
import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Do not regenerate AGENTS.md/CLAUDE.md on every dev run; the repo root owns those.
  agentRules: false,
  // Read by instrumentation-client.ts: the Sentry environment and release
  env: {
    NEXT_PUBLIC_VERCEL_ENV: process.env.VERCEL_ENV ?? "",
    NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA: process.env.VERCEL_GIT_COMMIT_SHA ?? "",
  },
  headers() {
    return Promise.resolve([
      {
        headers: [{ key: "Content-Type", value: "application/json" }],
        source: "/.well-known/apple-app-site-association",
      },
      // A Creator's page (/with/<code>) is for their audience: never indexed,
      // whatever the page's own robots tag says
      {
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
        source: "/with/:path*",
      },
    ]);
  },
  images: {
    remotePatterns: [{ hostname: "github.com", protocol: "https" }],
  },
  // `page.mdx` files are routes too (the policy pages)
  pageExtensions: ["ts", "tsx", "mdx"],
  reactStrictMode: true,
  // The privacy policy moved to /privacy, where the app and its App Store
  // listing link.
  redirects() {
    return Promise.resolve([
      { destination: "/privacy", permanent: true, source: "/privacy-policy" },
    ]);
  },
  // Proxy PostHog (the US Cloud project) through the site so ad blockers do
  // not drop analytics. The static and array rules must come before the
  // catch-all, since Next.js matches rewrites in order.
  rewrites() {
    return Promise.resolve([
      {
        destination: "https://us-assets.i.posthog.com/static/:path*",
        source: "/ingest/static/:path*",
      },
      {
        destination: "https://us-assets.i.posthog.com/array/:path*",
        source: "/ingest/array/:path*",
      },
      {
        destination: "https://us.i.posthog.com/:path*",
        source: "/ingest/:path*",
      },
    ]);
  },
  // Required to support PostHog trailing slash API requests.
  skipTrailingSlashRedirect: true,
  // Workspace packages ship TypeScript source
  transpilePackages: ["@fitme/observability"],
};

// Named rather than imported: Turbopack takes only serializable options
const withMDX = createMDX({ options: { remarkPlugins: ["remark-gfm"] } });

// Source maps for the commit's release go to fitme-site (SENTRY_ORG,
// SENTRY_PROJECT, SENTRY_AUTH_TOKEN, set on Vercel by the Sentry integration)
// and are deleted from the output; without a token the upload is skipped and
// the build still succeeds. Browser only: no server SDK, so nothing on the
// server is instrumented.
export default withSentryConfig(withMDX(nextConfig), {
  authToken: process.env.SENTRY_AUTH_TOKEN,
  autoInstrument: false,
  buildTimeInstrumentation: false,
  errorHandler: (error: Error) => {
    console.warn("Sentry source map upload failed:", error);
  },
  release: { name: process.env.VERCEL_GIT_COMMIT_SHA },
  silent: !process.env.CI,
  sourcemaps: {
    injectDebugIds: Boolean(process.env.SENTRY_AUTH_TOKEN),
    upload: Boolean(process.env.SENTRY_AUTH_TOKEN),
  },
  telemetry: false,
});
