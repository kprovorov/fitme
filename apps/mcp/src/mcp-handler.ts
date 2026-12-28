import {
  createMcpHandler,
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";
import type { McpServer, ProtocolEra } from "@modelcontextprotocol/server";
import { waitUntil } from "@vercel/functions";
import type { Context, Env } from "hono";

import type { RequestAnalytics } from "./analytics.js";
import { eraOf, unsupportedVersionAnswer } from "./protocol-version.js";

/**
 * The request the SDK reads. Nothing in front of the endpoint reads the raw
 * body today, but a middleware that read it through Hono (`c.req.json()`)
 * would leave the raw request unreadable: Hono keeps what it read, so the
 * request is rebuilt around that, as Clerk's `streamableHttpHandler` did.
 */
const readableRequest = async (c: Context): Promise<Request> => {
  const { raw } = c.req;

  // Read some other way, there's nothing to rebuild from
  if (!raw.bodyUsed || Object.keys(c.req.bodyCache).length === 0) {
    return raw;
  }

  return new Request(raw.url, {
    body: await c.req.text(),
    headers: raw.headers,
    method: raw.method,
    signal: raw.signal,
  });
};

/** Builds the fresh server that serves one request. */
type BuildServer = () => McpServer;

/**
 * Serves a client on a version before 2026-07-28: a fresh web-standard
 * Streamable HTTP transport, stateless (no session id generator: it issues no
 * session and needs none) and answering in JSON (`enableJsonResponse`). JSON
 * answers are also what lets the analytics SDK put its session token in the
 * `initialize` answer's `Mcp-Session-Id` header (`analytics.ts`): the
 * transport writes the response headers after the handler has run. The SDK
 * handler's own fallback for these clients would lose that header, so it
 * isn't used.
 */
const serveLegacy = async (
  request: Request,
  buildServer: BuildServer
): Promise<Response> => {
  const transport = new WebStandardStreamableHTTPServerTransport({
    enableJsonResponse: true,
    sessionIdGenerator: undefined,
  });

  try {
    await buildServer().connect(transport);

    // With JSON answers the response is whole once it resolves, so the
    // transport can close before it goes out.
    return await transport.handleRequest(request);
  } finally {
    // A failed close never turns a built answer (a write that committed)
    // into a 500, nor hides the request's own failure.
    await transport.close().catch(() => undefined);
  }
};

const SERVER_ERROR = 500;

/**
 * Serves a client on 2026-07-28, which has no handshake and no session: each
 * request says its version and its client in its own body. The SDK's handler
 * checks them and answers in JSON; `legacy: "reject"` since older clients
 * never get here. It always streams `subscriptions/listen`, whatever the
 * response mode, which would hold the Vercel function open until its 300 s
 * timeout (FIT-469), so no subscription is allowed (`maxSubscriptions: 0`
 * refuses each one in JSON): the tools never change while the server runs.
 *
 * The handler answers a failure of its own (the server couldn't be built)
 * with a 500 and hands the error to `onerror` only, along with every refusal;
 * the failure is thrown on, so the app reports it, and a refusal is not.
 */
const serveModern = async (
  request: Request,
  buildServer: BuildServer
): Promise<Response> => {
  let lastError: Error | undefined;

  const handler = createMcpHandler(buildServer, {
    legacy: "reject",
    // Only says that JSON answers drop notifications, on every request
    logger: {},
    maxSubscriptions: 0,
    onerror: (error) => {
      lastError = error;
    },
    responseMode: "json",
  });

  try {
    const response = await handler.fetch(request);

    if (response.status >= SERVER_ERROR && lastError) {
      throw lastError;
    }

    return response;
  } finally {
    await handler.close();
  }
};

/**
 * Instruments a request's fresh server for usage analytics (`analytics.ts`),
 * answering what to flush once the request is answered.
 */
export type InstrumentServer<E extends Env> = (
  server: McpServer,
  c: Context<E>
) => RequestAnalytics;

/**
 * Hands the request's analytics events over in the background: the response
 * never waits for PostHog, and a failure never reaches the request.
 */
const flushInBackground = (analytics: RequestAnalytics) => {
  waitUntil(analytics.flush().catch(() => undefined));
};

/**
 * The MCP endpoint's handler: a fresh server per request, so concurrent
 * requests share no state and the process scales without sticky sessions, in
 * front of both kinds of client (`eraOf`): 2026-07-28 and the versions before
 * it, on the same tools. Every answer is one JSON-RPC message, or a 202 with
 * no body for a POST carrying only notifications, never an event stream. The
 * SDK gets no auth info: tools act as the verified User through their
 * `ToolContext`, built by `createServer`. Given `instrumentServer`, each
 * request's server is instrumented for usage analytics, flushed once the
 * answer is built; without it nothing changes.
 */
export const mcpHandler =
  <E extends Env>(
    createServer: (c: Context<E>, era: ProtocolEra) => McpServer,
    instrumentServer?: InstrumentServer<E>
  ) =>
  async (c: Context<E>): Promise<Response> => {
    const request = await readableRequest(c);
    const { era, isVersionChecked } = await eraOf(request);

    const refused =
      era === "legacy" && isVersionChecked
        ? unsupportedVersionAnswer(request)
        : undefined;

    if (refused) {
      return refused;
    }

    let analytics: RequestAnalytics | undefined;

    const buildServer = () => {
      const server = createServer(c, era);
      analytics = instrumentServer?.(server, c);

      return server;
    };

    try {
      return era === "legacy"
        ? await serveLegacy(request, buildServer)
        : await serveModern(request, buildServer);
    } finally {
      if (analytics) {
        flushInBackground(analytics);
      }
    }
  };
