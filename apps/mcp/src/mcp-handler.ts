import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { waitUntil } from "@vercel/functions";
import type { Context, Env } from "hono";

import type { RequestAnalytics } from "./analytics.js";

/**
 * The request the transport reads. Nothing in front of the endpoint reads the
 * raw body today (the protocol version check reads a clone), but a middleware
 * that read it through Hono (`c.req.json()`) would leave the raw request
 * unreadable: Hono keeps what it read, so the request is rebuilt around that,
 * as Clerk's `streamableHttpHandler` did.
 */
const readableRequest = async (c: Context): Promise<Request> => {
  const { raw } = c.req;

  // Read some other way, there's nothing to rebuild from: the transport then
  // answers with its own parse error.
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
 * The MCP endpoint's handler: a fresh server and a fresh web-standard
 * Streamable HTTP transport per request, so concurrent requests share no state
 * and the process scales without sticky sessions. The transport is stateless
 * (no session id generator: it issues no session and needs none) and
 * answers in JSON (`enableJsonResponse`), so every answer is one JSON-RPC
 * message, or a 202 with no body for a POST carrying only notifications,
 * never an event stream. It passes no auth info: tools act as the verified
 * User through their `ToolContext`, built by `createServer`. Given
 * `instrumentServer`, each request's server is instrumented for usage
 * analytics, flushed once the answer is built; without it nothing changes.
 * JSON answers are also what lets the analytics SDK put its session token in
 * the `initialize` answer's `Mcp-Session-Id` header (`analytics.ts`): the
 * transport writes the response headers after the handler has run.
 */
export const mcpHandler =
  <E extends Env>(
    createServer: (c: Context<E>) => McpServer,
    instrumentServer?: InstrumentServer<E>
  ) =>
  async (c: Context<E>): Promise<Response> => {
    const transport = new WebStandardStreamableHTTPServerTransport({
      enableJsonResponse: true,
      sessionIdGenerator: undefined,
    });

    const server = createServer(c);
    const analytics = instrumentServer?.(server, c);

    try {
      await server.connect(transport);

      // With JSON answers the response is whole once it resolves, so the
      // transport can close before it goes out.
      return await transport.handleRequest(await readableRequest(c));
    } finally {
      // A failed close never turns a built answer (a write that committed)
      // into a 500, nor hides the request's own failure.
      await transport.close().catch(() => undefined);

      if (analytics) {
        flushInBackground(analytics);
      }
    }
  };
