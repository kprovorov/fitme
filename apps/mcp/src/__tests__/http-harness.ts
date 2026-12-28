import type {
  CallToolRequest,
  JSONRPCRequest,
} from "@modelcontextprotocol/server";
import { Hono } from "hono";
import { expect, vi } from "vitest";
import { z } from "zod";

import type { createApp } from "../create-app.js";

/**
 * The HTTP seam of the app tests: a stand-in for Clerk's Backend API (the
 * real Clerk SDK still authenticates against it) and the JSON-RPC requests a
 * Third-party app sends.
 */

const JSON_CONTENT_TYPE = /^application\/json/u;

export const CLERK_FRONTEND_API = "fitme-test.clerk.accounts.dev";
export const PUBLISHABLE_KEY = `pk_test_${btoa(`${CLERK_FRONTEND_API}$`)}`;

export const METADATA_URL =
  "http://localhost/.well-known/oauth-protected-resource";

export const CLERK_API_URL = "https://clerk.test";
export const acceptedTokens = new Map<string, string>();
export const verifiedTokens: string[] = [];
const tokenRequest = z.object({ access_token: z.string() });
const apiKeyRequest = z.object({ secret: z.literal("ak_test_key") });

/** A faithful Clerk Backend API boundary; the real SDK still authenticates. */
const clerkBackend = new Hono()
  .post("/oauth_applications/access_tokens/verify", async (c) => {
    const { access_token: token } = tokenRequest.parse(await c.req.json());
    verifiedTokens.push(token);
    const userId = acceptedTokens.get(token);

    if (!userId) {
      return c.json(
        {
          errors: [{ code: "resource_not_found", message: "Token not found" }],
        },
        404
      );
    }

    return c.json({
      client_id: "client_test",
      created_at: 0,
      expiration: null,
      expired: false,
      id: token,
      object: "clerk_idp_oauth_access_token",
      revocation_reason: null,
      revoked: false,
      scopes: ["openid", "profile", "email"],
      subject: userId,
      type: "oauth_token",
      updated_at: 0,
    });
  })
  .post("/api_keys/verify", async (c) => {
    const { secret } = apiKeyRequest.parse(await c.req.json());
    verifiedTokens.push(secret);

    return c.json({
      claims: null,
      created_at: 0,
      created_by: null,
      description: null,
      expiration: null,
      expired: false,
      id: "ak_test",
      last_used_at: null,
      name: "test",
      object: "api_key",
      revocation_reason: null,
      revoked: false,
      scopes: [],
      subject: "user_alice",
      type: "api_key",
      updated_at: 0,
    });
  });

export const clerkFetch = (
  input: string | URL | Request,
  init?: RequestInit
) => {
  const request = new Request(input, init);

  if (new URL(request.url).origin !== CLERK_API_URL) {
    throw new Error(`Unexpected request to ${request.url}`);
  }

  return Promise.resolve(clerkBackend.request(request));
};

/** A bearer token that the fake Backend API can accept or reject. */
export const clerkToken = (userId: string) => `oat_${userId}`;

export const signInAs = (userId: string) => {
  acceptedTokens.set(clerkToken(userId), userId);
};

export const rejectToken = () => {
  acceptedTokens.clear();
};

export type TestApp = ReturnType<typeof createApp>;

export const rpc = (
  app: TestApp,
  body: Pick<JSONRPCRequest, "method" | "params">,
  token?: string,
  extraHeaders: Record<string, string> = {}
): Promise<Response> => {
  const headers = new Headers({
    Accept: "application/json, text/event-stream",
    "Content-Type": "application/json",
  });

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  for (const [name, value] of Object.entries(extraHeaders)) {
    headers.set(name, value);
  }

  return Promise.resolve(
    app.request("/", {
      body: JSON.stringify({ id: 1, jsonrpc: "2.0", ...body }),
      headers,
      method: "POST",
    })
  );
};

/** The Third-party app a 2026-07-28 request names in its own body. */
const CLIENT_2026 = { name: "test", version: "0.0.0" };

/** What every 2026-07-28 request says about itself in `params._meta`. */
export const envelope = (
  version = "2026-07-28",
  clientInfo: typeof CLIENT_2026 = CLIENT_2026
) => ({
  "io.modelcontextprotocol/clientCapabilities": {},
  "io.modelcontextprotocol/clientInfo": clientInfo,
  "io.modelcontextprotocol/protocolVersion": version,
});

/** A request as a client on protocol 2026-07-28 sends it. */
export const rpc2026 = (
  app: TestApp,
  { method, params = {} }: Pick<JSONRPCRequest, "method" | "params">,
  token?: string,
  extraHeaders: Record<string, string> = {}
): Promise<Response> => {
  const headers: Record<string, string> = {
    "Mcp-Method": method,
    "Mcp-Protocol-Version": "2026-07-28",
  };

  if (typeof params.name === "string") {
    headers["Mcp-Name"] = params.name;
  }

  return rpc(
    app,
    {
      method,
      params: { ...params, _meta: { ...envelope(), ...params._meta } },
    },
    token,
    { ...headers, ...extraHeaders }
  );
};

export const initialize = (app: TestApp, token?: string) =>
  rpc(
    app,
    {
      method: "initialize",
      params: {
        capabilities: {},
        clientInfo: { name: "test", version: "0.0.0" },
        protocolVersion: "2025-06-18",
      },
    },
    token
  );

export const listTools = (app: TestApp, token?: string) =>
  rpc(app, { method: "tools/list" }, token);

/** A bodiless request to the MCP endpoint with some other method. */
export const requestMethod = (
  app: TestApp,
  method: string,
  token?: string,
  extraHeaders: Record<string, string> = {}
): Promise<Response> => {
  const headers = new Headers({
    // The standalone SSE stream a GET would open.
    Accept: "text/event-stream",
  });

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  for (const [name, value] of Object.entries(extraHeaders)) {
    headers.set(name, value);
  }

  return Promise.resolve(
    app.request("/", {
      headers,
      method,
    })
  );
};

export const callTool = (
  app: TestApp,
  name: string,
  token?: string,
  args: NonNullable<CallToolRequest["params"]["arguments"]> = {}
) =>
  rpc(app, { method: "tools/call", params: { arguments: args, name } }, token);

/** The one JSON-RPC message a 200 JSON response carries. */
export const readMessage = async (response: Response): Promise<unknown> => {
  expect(response.headers.get("Content-Type")).toMatch(JSON_CONTENT_TYPE);

  return await response.json();
};

const ToolResultMessage = z.object({
  result: z.object({
    content: z.tuple([z.object({ text: z.unknown() })], z.unknown()),
    isError: z.boolean().optional(),
  }),
});

/** The tool result inside a 200 JSON response. */
export const readToolResult = async (response: Response) => {
  const {
    result: {
      content: [content],
      isError,
    },
  } = ToolResultMessage.parse(await readMessage(response));

  return { isError: isError === true, text: String(content.text) };
};

/**
 * The environment the app needs to serve the MCP endpoint, with Clerk's
 * Backend API answered by the stand-in above. No token is accepted until
 * `signInAs`; undo with `vi.unstubAllEnvs()` and `vi.unstubAllGlobals()`.
 */
export const stubAppEnv = () => {
  vi.stubEnv("CLERK_SECRET_KEY", "sk_test_secret");
  vi.stubEnv("CLERK_PUBLISHABLE_KEY", PUBLISHABLE_KEY);
  vi.stubEnv(
    "FITME_DATABASE_URL",
    "postgresql://fitme.test:secret@127.0.0.1:1/postgres?application_name=mcp"
  );
  vi.stubEnv("MCP_PUBLIC_URL", "");
  vi.stubEnv("CLERK_API_URL", CLERK_API_URL);
  vi.stubGlobal("fetch", clerkFetch);
  acceptedTokens.clear();
  verifiedTokens.length = 0;
};
