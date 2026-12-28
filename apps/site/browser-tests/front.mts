import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer, request as httpRequest } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { buffer } from "node:stream/consumers";
import { gunzipSync } from "node:zlib";

/** A request that was on its way to an outside service. */
export interface CaughtRequest {
  /** As text, unzipped; empty without one, or for one that was cut off. */
  body: string;
  method: string;
  url: URL;
}

/** Where the site proxies PostHog (next.config.ts's rewrites). */
const POSTHOG_PATH = "/ingest/";

const posthogScripts = path.dirname(
  createRequire(import.meta.url).resolve("posthog-js")
);

/**
 * PostHog's remote config, with what the live project answers (2026-12-28):
 * replay, heatmaps and web vitals all on, so a build that starts one of them
 * too early is caught.
 */
const remoteConfig = {
  analytics: { endpoint: "/i/v0/e/" },
  autocapture_opt_out: false,
  captureDeadClicks: false,
  capturePerformance: {
    network_timing: true,
    web_vitals: true,
    web_vitals_allowed_metrics: null,
  },
  defaultIdentifiedOnly: true,
  elementsChainAsString: true,
  hasFeatureFlags: false,
  heatmaps: {
    captureMode: "all",
    urlAllowlist: [],
    urlAllowlistEnforced: false,
  },
  sessionRecording: {
    consoleLogRecordingEnabled: true,
    endpoint: "/s/",
    recorderVersion: "v2",
    scriptConfig: { script: "posthog-recorder" },
    version: 1,
  },
  siteApps: [],
  supportedCompression: ["gzip", "gzip-js"],
  surveys: false,
};

const isGzip = (body: Buffer) => body[0] === 0x1f && body[1] === 0x8b;

/** PostHog's own scripts come from the installed posthog-js, never its host. */
const answerAsPostHog = async (url: URL, response: ServerResponse) => {
  if (!url.pathname.startsWith(`${POSTHOG_PATH}static/`)) {
    response.setHeader("Content-Type", "application/json");
    response.end(
      JSON.stringify(url.pathname.endsWith("/config") ? remoteConfig : {})
    );

    return;
  }

  try {
    const script = await readFile(
      path.join(posthogScripts, path.basename(url.pathname))
    );

    response.setHeader("Content-Type", "text/javascript");
    response.end(script);
  } catch {
    response.writeHead(404).end();
  }
};

const passToSite = (request: IncomingMessage, response: ServerResponse) => {
  const passed = httpRequest(
    {
      headers: request.headers,
      host: "localhost",
      method: request.method,
      path: request.url,
      port: process.env.SITE_PORT,
    },
    (answer) => {
      response.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(response);
    }
  );

  passed.on("error", () => response.destroy());
  request.pipe(passed);
};

/**
 * Stands in front of the built site: passes every request on to it but
 * PostHog's, which it hands to `onCaught` and answers itself. The browser alone
 * can't catch those: what PostHog sends as a page is left (`sendBeacon`) goes
 * past Playwright's routes, and the site would proxy it to PostHog.
 */
const startFront = async (onCaught: (request: CaughtRequest) => void) => {
  const answer = async (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? "/", `http://${request.headers.host}`);

    if (!url.pathname.startsWith(POSTHOG_PATH)) {
      passToSite(request, response);

      return;
    }

    // Caught as it arrives: one cut off before its body is in still counts
    const caught = { body: "", method: request.method ?? "GET", url };
    onCaught(caught);
    const body = await buffer(request);
    caught.body = (isGzip(body) ? gunzipSync(body) : body).toString();
    await answerAsPostHog(url, response);
  };

  const server = createServer((request, response) => {
    // A page left halfway through a request is no error of the site's
    answer(request, response).catch(() => response.destroy());
  });

  server.listen(0, "localhost");
  await once(server, "listening");

  // SAFETY: a server listening on a port, not a pipe, has an AddressInfo
  const { port } = server.address() as AddressInfo;

  return {
    close: () => {
      server.closeAllConnections();
      server.close();
    },
    origin: `http://localhost:${port}`,
  };
};

export { POSTHOG_PATH, startFront };
