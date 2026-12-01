import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { Context, Env } from "hono";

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
 * The MCP endpoint's handler: a fresh server and a fresh web-standard
 * Streamable HTTP transport per request, so concurrent requests share no state
 * and the process scales without sticky sessions. The transport is stateless
 * (no session id generator: no `Mcp-Session-Id` is sent or needed) and
 * answers in JSON (`enableJsonResponse`), so every answer is one JSON-RPC
 * message, or a 202 with no body for a POST carrying only notifications,
 * never an event stream. It passes no auth info: tools act as the verified
 * User through their `ToolContext`, built by `createServer`.
 */
export const mcpHandler =
  <E extends Env>(createServer: (c: Context<E>) => McpServer) =>
  async (c: Context<E>): Promise<Response> => {
    const transport = new WebStandardStreamableHTTPServerTransport({
      enableJsonResponse: true,
      sessionIdGenerator: undefined,
    });

    try {
      await createServer(c).connect(transport);

      // With JSON answers the response is whole once it resolves, so the
      // transport can close before it goes out.
      return await transport.handleRequest(await readableRequest(c));
    } finally {
      // A failed close never turns a built answer (a write that committed)
      // into a 500, nor hides the request's own failure.
      await transport.close().catch(() => undefined);
    }
  };
