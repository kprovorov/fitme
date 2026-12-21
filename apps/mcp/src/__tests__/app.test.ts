import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  DEFAULT_MAX_REQUEST_BODY_SIZE,
  MAX_BATCH_SIZE,
} from "@modelcontextprotocol/sdk/server/requestBody.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  LATEST_PROTOCOL_VERSION,
  SUPPORTED_PROTOCOL_VERSIONS,
} from "@modelcontextprotocol/sdk/types.js";
import type { JSONRPCRequest } from "@modelcontextprotocol/sdk/types.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";

import { BAD_REQUEST_EVENT } from "../bad-request-log.js";
import { createApp } from "../create-app.js";
import type { ServicesFactory } from "../services.js";
import { fakeServices, ignoreReports, recordingReporter } from "./harness.js";
import {
  CLERK_FRONTEND_API,
  METADATA_URL,
  callTool,
  clerkToken,
  initialize,
  listTools,
  readMessage,
  readToolResult,
  rejectToken,
  requestMethod,
  rpc,
  signInAs,
  stubAppEnv,
  verifiedTokens,
} from "./http-harness.js";
import type { TestApp } from "./http-harness.js";

const PLAIN_TEXT = /^text\/plain/u;
const FIXTURE_SLUG = /^example-/u;

const LIBRARY_THUMBNAIL =
  /^https:\/\/project\.supabase\.co\/storage\/v1\/render\/image\/public\/library\//u;

const profiles = new Map<string, "metric" | "us">([
  ["user_alice", "metric"],
  ["user_bob", "us"],
]);

const unitsOf = {
  metric: { height: "cm", weight: "kg" },
  us: { height: "in", weight: "lbs" },
};

/** Services answering the Profile of whichever User they were built for. */
const profileServices: ServicesFactory = (userId) =>
  fakeServices({
    getProfile: () =>
      Promise.resolve({
        age: 30,
        gender: "female",
        height: 170,
        measurement_system: profiles.get(userId) ?? "metric",
        units: unitsOf[profiles.get(userId) ?? "metric"] ?? unitsOf.metric,
        weight: 60,
      }),
  });

/**
 * The app with fake services, recording the User id every services object is
 * built for, every User identified to observability and every reported error.
 */
const createTestApp = () => {
  const servicesUserIds: string[] = [];
  const identifiedUserIds: string[] = [];
  const { reportError, reported } = recordingReporter();

  const app = createApp({
    createServices: (userId) => {
      servicesUserIds.push(userId);

      return profileServices(userId);
    },
    identifyUser: (userId) => {
      identifiedUserIds.push(userId);
    },
    logRequests: false,
    reportError,
  });

  return { app, identifiedUserIds, reported, servicesUserIds };
};

// A revision no SDK will ever support (a client on 2026-07-28 today)
const UNSUPPORTED_VERSION = "9999-12-31";

const toolsListOn = (version: string) =>
  new Request("http://localhost/", {
    body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/list" }),
    headers: {
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${clerkToken("user_alice")}`,
      "Content-Type": "application/json",
      "Mcp-Protocol-Version": version,
    },
    method: "POST",
  });

/** What the SDK's own transport answers the request. */
const transportAnswer = async (request: Request) => {
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  await new McpServer({ name: "sdk", version: "0.0.0" }).connect(transport);

  try {
    return await transport.handleRequest(request);
  } finally {
    await transport.close();
  }
};

const oversizedBatch = () =>
  new Request("http://localhost/", {
    body: JSON.stringify(
      Array.from({ length: MAX_BATCH_SIZE + 1 }, (_, id) => ({
        id,
        jsonrpc: "2.0",
        method: "tools/list",
      }))
    ),
    headers: {
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${clerkToken("user_alice")}`,
      "Content-Type": "application/json",
      "Mcp-Protocol-Version": UNSUPPORTED_VERSION,
    },
    method: "POST",
  });

const oversized = (version: string) =>
  new Request("http://localhost/", {
    body: JSON.stringify({
      id: 1,
      jsonrpc: "2.0",
      method: "tools/list",
      params: { padding: "x".repeat(DEFAULT_MAX_REQUEST_BODY_SIZE) },
    }),
    headers: {
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${clerkToken("user_alice")}`,
      "Content-Type": "application/json",
      "Mcp-Protocol-Version": version,
    },
    method: "POST",
  });

describe("mcp app", () => {
  beforeEach(stubAppEnv);

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  describe("without a token", () => {
    it.each([
      ["initialize", initialize],
      ["tools/list", listTools],
      ["a catalog tool call", (app: TestApp) => callTool(app, "ping")],
      ["a user tool call", (app: TestApp) => callTool(app, "list_plans")],
    ])("answers %s with 401 and the metadata URL", async (_name, send) => {
      const { app, reported, servicesUserIds } = createTestApp();

      const response = await send(app);

      expect(response.status).toBe(401);
      expect(response.headers.get("WWW-Authenticate")).toBe(
        `Bearer resource_metadata="${METADATA_URL}"`
      );
      // RFC 6750: no error code when no credentials were sent.
      await expect(response.json()).resolves.not.toHaveProperty("error");
      expect(servicesUserIds).toStrictEqual([]);
      expect(reported).toStrictEqual([]);
    });

    it("treats a non-Bearer Authorization header as no token", async () => {
      const { app } = createTestApp();

      const response = await rpc(app, { method: "tools/list" }, undefined, {
        Authorization: "Basic abc",
      });

      expect(response.status).toBe(401);
      expect(response.headers.get("WWW-Authenticate")).not.toContain("error=");
    });

    it("answers GET with 401 before deciding the method is unsupported", async () => {
      const { app } = createTestApp();

      const response = await requestMethod(app, "GET");

      expect(response.status).toBe(401);
      expect(response.headers.get("WWW-Authenticate")).toBe(
        `Bearer resource_metadata="${METADATA_URL}"`
      );
    });

    it("exposes the challenge header to browser clients", async () => {
      const { app } = createTestApp();

      const response = await rpc(app, { method: "tools/list" }, undefined, {
        Origin: "https://example.com",
      });

      expect(response.status).toBe(401);
      expect(response.headers.get("Access-Control-Expose-Headers")).toContain(
        "WWW-Authenticate"
      );
    });
  });

  describe("with a token Clerk rejects", () => {
    it("answers 401 invalid_token on every method", async () => {
      rejectToken();
      const { app, servicesUserIds } = createTestApp();
      const token = clerkToken("user_alice");

      const responses = [
        await initialize(app, token),
        await listTools(app, token),
        await callTool(app, "ping", token),
      ];

      const bodies = await Promise.all(
        responses.map((response) => response.json())
      );

      for (const response of responses) {
        expect(response.status).toBe(401);
        expect(response.headers.get("WWW-Authenticate")).toBe(
          `Bearer error="invalid_token", error_description="The access token is invalid or expired. Sign in again.", resource_metadata="${METADATA_URL}"`
        );
      }

      for (const body of bodies) {
        expect(body).toMatchObject({ error: "invalid_token" });
      }

      expect(servicesUserIds).toStrictEqual([]);
    });

    it("rejects a verified Clerk API key because only OAuth tokens are accepted", async () => {
      rejectToken();
      const { app } = createTestApp();

      const response = await listTools(app, "ak_test_key");

      expect(verifiedTokens).toStrictEqual(["ak_test_key"]);
      expect(response.status).toBe(401);
      await expect(response.json()).resolves.toMatchObject({
        error: "invalid_token",
      });
    });
  });

  describe("misconfiguration", () => {
    it.each([
      "CLERK_SECRET_KEY",
      "CLERK_PUBLISHABLE_KEY",
      "FITME_DATABASE_URL",
    ])("answers 500 instead of serving when %s is missing", async (name) => {
      vi.stubEnv(name, "");
      signInAs("user_alice");
      const { app, servicesUserIds } = createTestApp();

      const withToken = await callTool(app, "ping", clerkToken("user_alice"));
      const withoutToken = await callTool(app, "ping");

      expect([withToken.status, withoutToken.status]).toStrictEqual([500, 500]);
      await expect(withToken.json()).resolves.toStrictEqual({
        error: {
          code: "not_configured",
          message: expect.stringContaining(name),
        },
      });
      expect(verifiedTokens).toStrictEqual([]);
      expect(servicesUserIds).toStrictEqual([]);
    });
  });

  describe("public routes", () => {
    it("serves /health without a token or config", async () => {
      vi.stubEnv("CLERK_SECRET_KEY", "");
      const { app } = createTestApp();

      const response = await app.request("/health");

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toStrictEqual({ ok: true });
    });

    it("serves the OpenAI Apps challenge from the env without a token or config", async () => {
      vi.stubEnv("CLERK_SECRET_KEY", "");
      vi.stubEnv("OPENAI_APPS_CHALLENGE", "challenge-token");
      const { app } = createTestApp();

      const response = await app.request("/.well-known/openai-apps-challenge");

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toMatch(PLAIN_TEXT);
      await expect(response.text()).resolves.toBe("challenge-token");
    });

    it.each(["", "   "])(
      "answers 404 for the OpenAI Apps challenge while its env is %j",
      async (value) => {
        vi.stubEnv("OPENAI_APPS_CHALLENGE", value);
        const { app } = createTestApp();

        const response = await app.request(
          "/.well-known/openai-apps-challenge"
        );

        expect(response.status).toBe(404);
      }
    );

    it("names the Clerk instance as the authorization server", async () => {
      const { app } = createTestApp();

      const response = await app.request(
        "http://localhost/.well-known/oauth-protected-resource"
      );

      expect(response.status).toBe(200);
      // The whole document: what MCP clients discover must not change with a
      // dependency upgrade.
      await expect(response.json()).resolves.toStrictEqual({
        authorization_data_locations_supported: ["header", "body"],
        authorization_data_types_supported: ["oauth_scope"],
        authorization_servers: [`https://${CLERK_FRONTEND_API}`],
        bearer_methods_supported: ["header"],
        jwks_uri: `https://${CLERK_FRONTEND_API}/.well-known/jwks.json`,
        key_challenges_supported: [
          {
            challenge_algs: ["S256"],
            challenge_type: "urn:ietf:params:oauth:pkce:code_challenge",
          },
        ],
        resource: "http://localhost/",
        resource_name: "Fitme",
        service_documentation: "https://clerk.com/docs",
        token_introspection_endpoint: `https://${CLERK_FRONTEND_API}/oauth/token`,
        token_introspection_endpoint_auth_methods_supported: [
          "client_secret_post",
          "client_secret_basic",
        ],
        token_types_supported: [
          "urn:ietf:params:oauth:token-type:access_token",
        ],
      });
    });

    it("answers a reported 500 instead of metadata without a publishable key", async () => {
      vi.stubEnv("CLERK_PUBLISHABLE_KEY", "");
      const { app, reported } = createTestApp();

      const response = await app.request(
        "/.well-known/oauth-protected-resource"
      );

      expect(response.status).toBe(500);
      expect(reported).toHaveLength(1);
    });

    it("advertises MCP_PUBLIC_URL as the resource behind a proxy", async () => {
      vi.stubEnv("MCP_PUBLIC_URL", "https://mcp.fitmeproject.com");
      const { app } = createTestApp();

      const metadata = await app.request(
        "http://internal:3002/.well-known/oauth-protected-resource"
      );

      const challenge = await callTool(app, "list_plans");

      await expect(metadata.json()).resolves.toMatchObject({
        resource: "https://mcp.fitmeproject.com/",
      });
      expect(challenge.headers.get("WWW-Authenticate")).toBe(
        'Bearer resource_metadata="https://mcp.fitmeproject.com/.well-known/oauth-protected-resource"'
      );
    });
  });

  describe("with a valid Clerk token", () => {
    it("runs services as the Clerk User", async () => {
      signInAs("user_alice");
      const { app, servicesUserIds } = createTestApp();

      const response = await callTool(
        app,
        "get_profile",
        clerkToken("user_alice")
      );

      expect(response.status).toBe(200);
      const result = await readToolResult(response);
      expect(result.isError).toBeFalsy();
      expect(JSON.parse(result.text)).toMatchObject({
        measurement_system: "metric",
      });
      expect(servicesUserIds).toStrictEqual(["user_alice"]);
    });

    it("scopes each request to its own User", async () => {
      const { app } = createTestApp();

      signInAs("user_alice");

      const alice = await callTool(
        app,
        "get_profile",
        clerkToken("user_alice")
      );

      signInAs("user_bob");

      const bob = await callTool(app, "get_profile", clerkToken("user_bob"));

      const aliceResult = await readToolResult(alice);
      const bobResult = await readToolResult(bob);

      expect(JSON.parse(aliceResult.text)).toMatchObject({
        measurement_system: "metric",
        units: { height: "cm", weight: "kg" },
      });
      expect(JSON.parse(bobResult.text)).toMatchObject({
        measurement_system: "us",
        units: { height: "in", weight: "lbs" },
      });
    });

    it("serves initialize, tools/list and catalog tools without touching the database", async () => {
      signInAs("user_alice");
      const { app, servicesUserIds } = createTestApp();
      const token = clerkToken("user_alice");

      const initialized = await initialize(app, token);
      const tools = await listTools(app, token);
      const ping = await callTool(app, "ping", token);
      const responses = [initialized, tools, ping];

      expect(responses.map((response) => response.status)).toStrictEqual([
        200, 200, 200,
      ]);
      const pingResult = await readToolResult(ping);

      expect(pingResult.isError).toBeFalsy();
      expect(servicesUserIds).toStrictEqual([]);
    });

    it("answers initialize, tools/list and tools/call with one JSON-RPC message, never a stream", async () => {
      signInAs("user_alice");
      const { app } = createTestApp();
      const token = clerkToken("user_alice");

      const responses = [
        await initialize(app, token),
        await listTools(app, token),
        await callTool(app, "ping", token),
      ];

      const messages = await Promise.all(responses.map(readMessage));

      expect(responses.map((response) => response.status)).toStrictEqual([
        200, 200, 200,
      ]);
      expect(messages).toStrictEqual([
        expect.objectContaining({
          id: 1,
          jsonrpc: "2.0",
          result: expect.objectContaining({
            serverInfo: expect.objectContaining({ name: expect.any(String) }),
          }),
        }),
        expect.objectContaining({
          id: 1,
          jsonrpc: "2.0",
          result: {
            tools: expect.arrayContaining([
              expect.objectContaining({ name: "ping" }),
              expect.objectContaining({ name: "get_profile" }),
            ]),
          },
        }),
        expect.objectContaining({
          id: 1,
          jsonrpc: "2.0",
          result: expect.objectContaining({ content: expect.any(Array) }),
        }),
      ]);
    });

    it("stays stateless: no Mcp-Session-Id is sent, and none is needed", async () => {
      signInAs("user_alice");
      const { app } = createTestApp();
      const token = clerkToken("user_alice");

      const initialized = await initialize(app, token);
      // A tool call with no session header and no initialize before it on
      // this server instance.
      const ping = await callTool(app, "ping", token);

      expect(initialized.headers.get("Mcp-Session-Id")).toBeNull();
      expect(ping.headers.get("Mcp-Session-Id")).toBeNull();
      expect(ping.status).toBe(200);
      await expect(readToolResult(ping)).resolves.toMatchObject({
        isError: false,
      });
    });

    it("answers a POST of notifications only with 202 and no body", async () => {
      signInAs("user_alice");
      const { app, reported } = createTestApp();

      const response = await app.request("/", {
        body: JSON.stringify({
          jsonrpc: "2.0",
          method: "notifications/initialized",
        }),
        headers: {
          Accept: "application/json, text/event-stream",
          Authorization: `Bearer ${clerkToken("user_alice")}`,
          "Content-Type": "application/json",
        },
        method: "POST",
      });

      expect(response.status).toBe(202);
      await expect(response.text()).resolves.toBe("");
      expect(reported).toStrictEqual([]);
    });

    it("reports an unexpected tool failure and shows it as an isError result", async () => {
      signInAs("user_alice");
      const crash = new Error("connection reset");
      const { reportError, reported } = recordingReporter();

      const app = createApp({
        createServices: () =>
          fakeServices({ getProfile: () => Promise.reject(crash) }),
        logRequests: false,
        reportError,
      });

      const response = await callTool(
        app,
        "get_profile",
        clerkToken("user_alice")
      );

      expect(response.status).toBe(200);
      await expect(readToolResult(response)).resolves.toMatchObject({
        isError: true,
      });
      expect(reported).toStrictEqual([crash]);
    });

    it("reports missing database config as a tool error", async () => {
      signInAs("user_alice");

      const app = createApp({
        createServices: () => null,
        logRequests: false,
        reportError: ignoreReports,
      });

      const response = await callTool(
        app,
        "get_profile",
        clerkToken("user_alice")
      );

      expect(response.status).toBe(200);
      const result = await readToolResult(response);
      expect(result.isError).toBeTruthy();
      expect(result.text).toContain("not configured");
    });

    it("serves list_exercises from the committed fixture, with no Library API configured", async () => {
      signInAs("user_alice");
      vi.stubEnv("LIBRARY_BUNDLE", "");
      vi.stubEnv("SUPABASE_URL", "https://project.supabase.co");
      vi.stubEnv("VERCEL_ENV", "");

      const app = createApp({
        logRequests: false,
        reportError: ignoreReports,
      });

      const response = await callTool(
        app,
        "list_exercises",
        clerkToken("user_alice")
      );

      expect(response.status).toBe(200);
      const result = await readToolResult(response);
      expect(result.isError).toBeFalsy();

      // SAFETY: a successful list_exercises answers its page as JSON.
      const page = JSON.parse(result.text) as {
        exercises: { slug: string; thumbnail_url: string }[];
        total: number;
      };

      expect(page.total).toBeGreaterThan(0);
      expect(page.exercises[0]?.slug).toMatch(FIXTURE_SLUG);
      expect(page.exercises[0]?.thumbnail_url).toMatch(LIBRARY_THUMBNAIL);
    });

    // Stateless: there is no server-initiated SSE stream to open and no session
    // to terminate, so every method but POST is refused at once. Letting the SDK
    // handle a GET left the stream (and the Vercel function) open until the
    // 300 s timeout (FIT-469).
    it.each(["GET", "DELETE", "PUT", "PATCH"])(
      "answers %s with 405 and Allow: POST",
      async (method) => {
        signInAs("user_alice");
        const { app, reported } = createTestApp();

        const response = await requestMethod(
          app,
          method,
          clerkToken("user_alice")
        );

        // The status first: before the fix a GET answered 200 with an SSE stream
        // that never ends, so reading the body would hang the test.
        expect(response.status).toBe(405);
        expect(response.headers.get("Allow")).toBe("POST");
        await expect(response.json()).resolves.toMatchObject({
          error: { code: "method_not_allowed" },
        });
        expect(reported).toStrictEqual([]);
      }
    );

    // `refuseNonPost` runs before `answerUnsupportedProtocolVersion` (FIT-561):
    // the client that opened these streams is the one negotiating a newer
    // revision, and the spec tells it to expect a 405 for the stream, not a
    // version error.
    it("answers GET with 405 even on an unsupported protocol version", async () => {
      signInAs("user_alice");
      const { app, reported } = createTestApp();

      const response = await requestMethod(
        app,
        "GET",
        clerkToken("user_alice"),
        {
          "Mcp-Protocol-Version": "2026-07-28",
        }
      );

      expect(response.status).toBe(405);
      expect(response.headers.get("Allow")).toBe("POST");
      expect(reported).toStrictEqual([]);
    });
  });

  describe("protocol version", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("answers an unsupported version as the transport would, never reaching it", async () => {
      signInAs("user_alice");
      const { app, reported } = createTestApp();
      const expected = await transportAnswer(toolsListOn(UNSUPPORTED_VERSION));

      const handleRequest = vi.spyOn(
        WebStandardStreamableHTTPServerTransport.prototype,
        "handleRequest"
      );

      const response = await app.request(toolsListOn(UNSUPPORTED_VERSION));

      expect(response.status).toBe(400);
      expect(response.headers.get("Content-Type")).toBe(
        expected.headers.get("Content-Type")
      );
      const body = await response.json();
      expect(body).toStrictEqual(await expected.json());
      expect(body).toMatchObject({
        error: {
          message: expect.stringContaining(
            `Unsupported protocol version: ${UNSUPPORTED_VERSION}`
          ),
        },
      });
      // Sentry's MCP integration reports every error the transport raises
      expect({ calls: handleRequest.mock.calls, reported }).toStrictEqual({
        calls: [],
        reported: [],
      });
    });

    it("leaves a batch over the transport's limit to the transport", async () => {
      signInAs("user_alice");
      const { app } = createTestApp();

      const expected = await transportAnswer(oversizedBatch());

      const response = await app.request(oversizedBatch());

      await expect(response.json()).resolves.toStrictEqual(
        await expected.json()
      );
      expect(response.status).toBe(expected.status);
    });

    it("leaves a body over the transport's size limit to the transport", async () => {
      signInAs("user_alice");
      const { app } = createTestApp();

      const expected = await transportAnswer(oversized(UNSUPPORTED_VERSION));

      const response = await app.request(oversized(UNSUPPORTED_VERSION));

      expect(response.status).toBe(413);
      await expect(response.json()).resolves.toStrictEqual(
        await expected.json()
      );
    });

    it.each([
      ["alone", (request: JSONRPCRequest) => request],
      ["in a batch", (request: JSONRPCRequest) => [request]],
    ])(
      "lets the SDK negotiate an initialize request %s, whatever the header says",
      async (_, wrap) => {
        signInAs("user_alice");
        const { app } = createTestApp();

        const response = await app.request("/", {
          body: JSON.stringify(
            wrap({
              id: 1,
              jsonrpc: "2.0",
              method: "initialize",
              params: {
                capabilities: {},
                clientInfo: { name: "test", version: "0.0.0" },
                protocolVersion: UNSUPPORTED_VERSION,
              },
            })
          ),
          headers: {
            Accept: "application/json, text/event-stream",
            Authorization: `Bearer ${clerkToken("user_alice")}`,
            "Content-Type": "application/json",
            "Mcp-Protocol-Version": UNSUPPORTED_VERSION,
          },
          method: "POST",
        });

        expect(response.status).toBe(200);
        await expect(response.text()).resolves.toContain(
          `"protocolVersion":"${LATEST_PROTOCOL_VERSION}"`
        );
      }
    );

    it.each(SUPPORTED_PROTOCOL_VERSIONS)(
      "serves a request on %s",
      async (version) => {
        signInAs("user_alice");
        const { app } = createTestApp();

        const response = await app.request(toolsListOn(version));

        expect(response.status).toBe(200);
      }
    );
  });

  // FIT-1267: the 400s are unreported, so each logs one line saying why
  describe("bad request log", () => {
    const CLIENT = "openai-mcp/1.0.0";

    let warn: MockInstance<typeof console.warn>;

    beforeEach(() => {
      warn = vi.spyOn(console, "warn").mockReturnValue(undefined);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    /** The bad request lines written, parsed. */
    const loggedLines = () =>
      warn.mock.calls
        .map(([line]) => String(line))
        .filter((line) => line.includes(BAD_REQUEST_EVENT))
        .map((line) => JSON.parse(line) as unknown);

    const post = (
      body: string,
      headers: Record<string, string> = {}
    ): Request =>
      new Request("http://localhost/", {
        body,
        headers: {
          Accept: "application/json, text/event-stream",
          Authorization: `Bearer ${clerkToken("user_alice")}`,
          "Content-Type": "application/json",
          "User-Agent": CLIENT,
          ...headers,
        },
        method: "POST",
      });

    const toolsList = JSON.stringify({
      id: 1,
      jsonrpc: "2.0",
      method: "tools/list",
    });

    it("logs an unsupported protocol version with the version the client sent", async () => {
      signInAs("user_alice");
      const { app, reported } = createTestApp();

      const response = await app.request(
        post(toolsList, { "Mcp-Protocol-Version": UNSUPPORTED_VERSION })
      );

      expect(response.status).toBe(400);
      expect(loggedLines()).toStrictEqual([
        {
          event: BAD_REQUEST_EVENT,
          protocol_version: UNSUPPORTED_VERSION,
          reason: "unsupported_protocol_version",
          user_agent: CLIENT,
        },
      ]);
      expect(reported).toStrictEqual([]);
    });

    it("logs a batch over the transport's limit", async () => {
      signInAs("user_alice");
      const { app } = createTestApp();

      const batch = JSON.stringify(
        Array.from({ length: MAX_BATCH_SIZE + 1 }, (_, id) => ({
          id,
          jsonrpc: "2.0",
          method: "tools/list",
        }))
      );

      const response = await app.request(post(batch));

      expect(response.status).toBe(400);
      expect(loggedLines()).toStrictEqual([
        {
          event: BAD_REQUEST_EVENT,
          reason: "batch_too_large",
          user_agent: CLIENT,
        },
      ]);
    });

    it("logs a body that isn't JSON", async () => {
      signInAs("user_alice");
      const { app } = createTestApp();

      const response = await app.request(post("{not json"));

      expect(response.status).toBe(400);
      expect(loggedLines()).toStrictEqual([
        {
          event: BAD_REQUEST_EVENT,
          reason: "invalid_json",
          user_agent: CLIENT,
        },
      ]);
    });

    it("logs any other 400 the transport answers", async () => {
      signInAs("user_alice");
      const { app } = createTestApp();

      // JSON, but no JSON-RPC message
      const response = await app.request(post(JSON.stringify({ hello: 1 })));

      expect(response.status).toBe(400);
      expect(loggedLines()).toStrictEqual([
        {
          event: BAD_REQUEST_EVENT,
          reason: "transport_other",
          user_agent: CLIENT,
        },
      ]);
    });

    it("logs no user agent when the client sends none", async () => {
      signInAs("user_alice");
      const { app } = createTestApp();
      const request = post("{not json");
      request.headers.delete("User-Agent");

      await app.request(request);

      expect(loggedLines()).toStrictEqual([
        { event: BAD_REQUEST_EVENT, reason: "invalid_json", user_agent: null },
      ]);
    });

    it("cuts a long user agent and protocol version", async () => {
      signInAs("user_alice");
      const { app } = createTestApp();

      await app.request(
        post(toolsList, {
          "Mcp-Protocol-Version": "9".repeat(500),
          "User-Agent": "u".repeat(500),
        })
      );

      expect(loggedLines()).toStrictEqual([
        {
          event: BAD_REQUEST_EVENT,
          protocol_version: "9".repeat(64),
          reason: "unsupported_protocol_version",
          user_agent: "u".repeat(256),
        },
      ]);
    });

    it("logs nothing of the body, the token or the User", async () => {
      signInAs("user_alice");
      const { app } = createTestApp();
      const token = clerkToken("user_alice");

      await app.request(post('{"secret": "squat 140kg"'));
      await app.request(
        post(toolsList, { "Mcp-Protocol-Version": UNSUPPORTED_VERSION })
      );

      const written = warn.mock.calls.flat().map(String).join("\n");

      expect(loggedLines()).toHaveLength(2);
      expect(written).not.toContain("squat");
      expect(written).not.toContain("tools/list");
      expect(written).not.toContain(token);
      expect(written).not.toContain("user_alice");
    });

    it("logs nothing for an answer that isn't a 400", async () => {
      signInAs("user_alice");
      const { app } = createTestApp();

      const answers = [
        await app.request(post(toolsList)),
        await app.request(oversized(UNSUPPORTED_VERSION)),
        await requestMethod(app, "GET", clerkToken("user_alice")),
      ];

      rejectToken();
      answers.push(await listTools(app, "oat_expired"));

      expect(answers.map((response) => response.status)).toStrictEqual([
        200, 413, 405, 401,
      ]);
      expect(loggedLines()).toStrictEqual([]);
    });
  });

  describe("observability", () => {
    it("identifies the verified Clerk User, never one from tool input", async () => {
      signInAs("user_alice");
      const { app, identifiedUserIds } = createTestApp();

      await callTool(app, "get_profile", clerkToken("user_alice"), {
        userId: "user_mallory",
      });

      expect(identifiedUserIds).toStrictEqual(["user_alice"]);
    });

    it("neither identifies nor reports a rejected token", async () => {
      rejectToken();
      const { app, identifiedUserIds, reported } = createTestApp();

      const response = await listTools(app, "oat_expired");

      expect(response.status).toBe(401);
      expect(identifiedUserIds).toStrictEqual([]);
      expect(reported).toStrictEqual([]);
    });

    it("reports an unhandled error and answers a JSON 500", async () => {
      signInAs("user_alice");

      const crash = new Error("Identification failed");
      const { reportError, reported } = recordingReporter();

      const app = createApp({
        identifyUser: () => {
          throw crash;
        },
        logRequests: false,
        reportError,
      });

      const response = await listTools(app, clerkToken("user_alice"));

      expect(response.status).toBe(500);
      await expect(response.json()).resolves.toStrictEqual({
        error: { code: "internal_error", message: "Internal server error" },
      });
      expect(reported).toStrictEqual([crash]);
    });
  });
});
