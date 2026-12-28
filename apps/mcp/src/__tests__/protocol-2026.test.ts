import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import type { VersionNegotiationMode } from "@modelcontextprotocol/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../create-app.js";
import type { UserServices } from "../services.js";
import {
  call,
  fakeServices,
  recordingReporter,
  testLibrary,
} from "./harness.js";
import {
  clerkToken,
  envelope,
  readMessage,
  rpc2026,
  signInAs,
  stubAppEnv,
} from "./http-harness.js";
import type { TestApp } from "./http-harness.js";

const TOKEN = clerkToken("user_alice");

const PROFILE = {
  age: 30,
  gender: "female",
  height: 170,
  measurement_system: "metric",
  units: { height: "cm", weight: "kg" },
  weight: 60,
} as const;

const createTestApp = (services: Partial<UserServices> = {}) => {
  const { reportError, reported } = recordingReporter();

  const app = createApp({
    analytics: null,
    createServices: () => fakeServices(services),
    library: testLibrary(),
    logRequests: false,
    reportError,
  });

  return { app, reported };
};

/**
 * The SDK's own client, as a Third-party app runs it, over the app: it tries
 * 2026-07-28 first and falls back on what the server answers. Every answer's
 * status and content type is kept.
 */
const connectOver = async (
  app: TestApp,
  mode: VersionNegotiationMode = "auto"
) => {
  const answers: { contentType: string | null; status: number }[] = [];

  const client = new Client(
    { name: "test", version: "0.0.0" },
    { versionNegotiation: { mode } }
  );

  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://localhost/"), {
      fetch: async (url, init) => {
        const response = await app.request(new Request(url, init));

        answers.push({
          contentType: response.headers.get("Content-Type"),
          status: response.status,
        });

        return response;
      },
      requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } },
    })
  );

  return { answers, client };
};

describe("a client on 2026-07-28", () => {
  beforeEach(() => {
    stubAppEnv();
    signInAs("user_alice");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("lists and calls tools with no refused request first, every answer JSON", async () => {
    const { app, reported } = createTestApp({
      getProfile: () => Promise.resolve(PROFILE),
    });

    const { answers, client } = await connectOver(app);
    const { tools } = await client.listTools();
    const profile = await call(client, "get_profile");

    expect(client.getNegotiatedProtocolVersion()).toBe("2026-07-28");
    expect(tools.map(({ name }) => name)).toContain("get_profile");
    expect(profile.json).toMatchObject({ measurement_system: "metric" });
    expect(answers).toStrictEqual(
      answers.map(() => ({ contentType: "application/json", status: 200 }))
    );
    expect(reported).toStrictEqual([]);
  });

  it("gets the same tools as a client on an older version", async () => {
    const { app } = createTestApp();

    const { client } = await connectOver(app);
    const { client: older } = await connectOver(app, "legacy");

    const { tools } = await client.listTools();
    const { tools: olderTools } = await older.listTools();

    /** What a tool is, without what each version's list says of itself. */
    const contracts = (listed: typeof tools) =>
      listed.map(({ execution: _, inputSchema, ...tool }) => {
        const { $schema: __, ...schema } = inputSchema;

        return { ...tool, inputSchema: schema };
      });

    expect(older.getNegotiatedProtocolVersion()).toBe("2025-11-25");
    expect(contracts(tools)).toStrictEqual(contracts(olderTools));
    expect(client.getInstructions()).toBe(older.getInstructions());
  });

  it("is told the version isn't supported when it is newer than the server's, unreported", async () => {
    const { app, reported } = createTestApp();
    const version = "9999-12-31";

    const response = await rpc2026(
      app,
      { method: "tools/list", params: { _meta: envelope(version) } },
      TOKEN,
      { "Mcp-Protocol-Version": version }
    );

    expect(response.status).toBe(400);
    await expect(readMessage(response)).resolves.toMatchObject({
      error: {
        code: -32_022,
        data: { requested: version, supported: ["2026-07-28"] },
      },
    });
    expect(reported).toStrictEqual([]);
  });

  // The SDK always streams this one, which would hold the Vercel function
  // open until its 300 s timeout (FIT-469)
  it("is refused subscriptions/listen in JSON, never given a stream", async () => {
    const { app, reported } = createTestApp();

    const response = await rpc2026(
      app,
      {
        method: "subscriptions/listen",
        params: { notifications: { toolsListChanged: true } },
      },
      TOKEN
    );

    // The type first: reading a stream's body would hang the test
    await expect(readMessage(response)).resolves.toMatchObject({
      error: { code: expect.any(Number) },
      id: 1,
    });
    expect(reported).toStrictEqual([]);
  });

  it("is told the tool list never changes, so it has nothing to subscribe to", async () => {
    const { app } = createTestApp();

    const { client } = await connectOver(app);

    expect(client.getServerCapabilities()).toStrictEqual({
      tools: { listChanged: false },
    });
  });

  it("gets a JSON 500, reported, when the server can't be built", async () => {
    const crash = new Error("No tools today");
    const { reportError, reported } = recordingReporter();

    const app = createApp({
      analytics: {
        instrument: () => {
          throw crash;
        },
      },
      logRequests: false,
      reportError,
    });

    const response = await rpc2026(app, { method: "tools/list" }, TOKEN);

    expect(response.status).toBe(500);
    await expect(readMessage(response)).resolves.toStrictEqual({
      error: { code: "internal_error", message: "Internal server error" },
    });
    expect(reported).toStrictEqual([crash]);
  });
});
