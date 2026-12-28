import type { JSONRPCRequest } from "@modelcontextprotocol/server";
import { PostHog } from "posthog-node";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  toAllowedEvent,
  analyticsFromEnv,
  createAnalytics,
} from "../analytics.js";
import type { Analytics } from "../analytics.js";
import { createApp } from "../create-app.js";
import type { UserServices } from "../services.js";
import {
  fakeServices,
  recordingReporter,
  SET_ID,
  WORKOUT_ID,
} from "./harness.js";
import {
  callTool,
  clerkToken,
  envelope,
  initialize,
  listTools,
  readMessage,
  readToolResult,
  requestMethod,
  rpc,
  rpc2026,
  signInAs,
  stubAppEnv,
} from "./http-harness.js";
import type { TestApp } from "./http-harness.js";
import { RecordingPostHog } from "./recording-posthog.js";

// Recognisable values: none may reach PostHog
const WEIGHT = 187.25;
const NOTE = "Left knee clicks on the way down, ask physio Zanzibar";
const SECRET_ERROR = "pool exhausted on host db-7f3a9";

const LOGGED_SET = {
  id: SET_ID,
  logged_at: "2026-12-01T10:30:00+00:00",
  note: NOTE,
  order: 1,
  reps_completed: 7,
  reps_recommended: 8,
  rest_recommended: 90,
  weight_completed: WEIGHT,
  weight_recommended: 185,
};

const LOG_SET_ARGS = {
  repsCompleted: 7,
  setId: SET_ID,
  weightCompleted: WEIGHT,
};

const NOTE_ARGS = {
  expectedNote: "",
  exerciseSlug: "bench-press",
  note: NOTE,
};

/** Services every tool call below runs on. */
const SERVICES: Partial<UserServices> = {
  logSet: () => Promise.resolve({ set: LOGGED_SET, status: "logged" }),
  setExerciseNote: ({ exerciseSlug, note }) =>
    Promise.resolve({
      note: {
        exercise_slug: exerciseSlug,
        note,
        updated_at: "2026-12-01T10:30:00+00:00",
      },
      status: "saved",
    }),
};

/**
 * The app as a Third-party app reaches it, with the real MCP analytics SDK
 * between the server and `client`, a recording PostHog client.
 */
const createAnalyticsApp = ({
  analytics,
  client = new RecordingPostHog(),
  defaultLogger = false,
  serverBuild,
  services = SERVICES,
}: {
  /** Overrides the analytics built over `client`; `null` turns them off. */
  analytics?: Analytics | null;
  client?: RecordingPostHog;
  /** Passes no logger, so the SDK gets the default one, the console. */
  defaultLogger?: boolean;
  serverBuild?: string;
  services?: Partial<UserServices>;
} = {}) => {
  const { reportError, reported } = recordingReporter();
  const logged: string[] = [];
  // Resolves on the SDK's first log line, so a test waits for it directly
  let logOnce: () => void = () => undefined;

  const firstLog = new Promise<void>((resolve) => {
    logOnce = resolve;
  });

  const app = createApp({
    analytics:
      analytics === undefined
        ? createAnalytics({
            client,
            logger: defaultLogger
              ? undefined
              : (message) => {
                  logged.push(message);
                  logOnce();
                },
            serverBuild,
          })
        : analytics,
    createServices: () => fakeServices(services),
    identifyUser: () => undefined,
    logRequests: false,
    reportError,
  });

  return { app, client, firstLog, logged, reported };
};

const TOKEN = clerkToken("user_alice");

const logSet = (app: TestApp) => callTool(app, "log_set", TOKEN, LOG_SET_ARGS);

const setNote = (app: TestApp) =>
  callTool(app, "set_exercise_note", TOKEN, NOTE_ARGS);

/** The Third-party apps below, as they name themselves at initialize. */
const CHATGPT = { name: "openai-mcp", version: "1.0.0" };
const CLAUDE = { name: "Anthropic/ClaudeAI", version: "0.1.0" };

const initializeAs = (app: TestApp, clientInfo: typeof CHATGPT) =>
  rpc(
    app,
    {
      method: "initialize",
      params: {
        capabilities: {},
        clientInfo,
        protocolVersion: "2025-06-18",
      },
    },
    TOKEN
  );

/** `log_set` with these request headers and this `_meta`. */
const logSetWith = (
  app: TestApp,
  headers: Record<string, string>,
  meta: Record<string, string> = {}
) =>
  rpc(
    app,
    {
      method: "tools/call",
      params: {
        arguments: LOG_SET_ARGS,
        name: "log_set",
        _meta: meta,
      },
    },
    TOKEN,
    headers
  );

/** Every request below answers JSON: its status and body, for comparing. */
const answerOf = async (response: Response) => ({
  body: await readMessage(response),
  status: response.status,
});

describe("MCP usage analytics", () => {
  beforeEach(() => {
    stubAppEnv();
    vi.stubEnv("POSTHOG_PROJECT_API_KEY", "");
    signInAs("user_alice");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("sends one tool-call event as the verified User, with the tool, its argument names and a duration", async () => {
    const { app, client } = createAnalyticsApp();

    const response = await logSet(app);
    await client.flushed();

    expect(response.status).toBe(200);
    expect(client.captured).toStrictEqual([
      expect.objectContaining({
        distinctId: "user_alice",
        event: "$mcp_tool_call",
        properties: expect.objectContaining({
          $mcp_duration_ms: expect.any(Number),
          $mcp_input_keys: ["repsCompleted", "setId", "weightCompleted"],
          $mcp_is_error: false,
          $mcp_tool_name: "log_set",
        }),
      }),
    ]);
  });

  it("sends each request's events as that request's own User", async () => {
    signInAs("user_bob");
    const { app, client } = createAnalyticsApp();

    await logSet(app);
    await callTool(app, "log_set", clerkToken("user_bob"), LOG_SET_ARGS);
    await client.flushed(2);

    expect(client.captured.map(({ distinctId }) => distinctId)).toStrictEqual([
      "user_alice",
      "user_bob",
    ]);
  });

  it("sends no argument value and no result, a Note's text and a weight among them", async () => {
    const { app, client } = createAnalyticsApp();

    const responses = [await logSet(app), await setNote(app)];
    await client.flushed(2);

    const values = [NOTE, "Zanzibar", String(WEIGHT), SET_ID, "bench-press"];
    const answers = JSON.stringify(await Promise.all(responses.map(answerOf)));
    const sent = JSON.stringify(client.captured);

    // Every value is in what the Third-party app got back...
    expect(values.filter((value) => !answers.includes(value))).toStrictEqual(
      []
    );
    // ...and none in what reached PostHog
    expect(client.captured).toHaveLength(2);
    expect(values.filter((value) => sent.includes(value))).toStrictEqual([]);
  });

  it("sends a Workout tool's name and argument names, never the workout's id", async () => {
    const { app, client } = createAnalyticsApp({
      services: { deleteWorkout: () => Promise.resolve(true) },
    });

    const response = await callTool(app, "delete_workout", TOKEN, {
      workoutId: WORKOUT_ID,
    });

    await client.flushed();

    const [event] = client.captured;

    expect(client.captured).toHaveLength(1);
    expect(event?.properties).toMatchObject({
      $mcp_input_keys: ["workoutId"],
      $mcp_is_error: false,
      $mcp_tool_name: "delete_workout",
    });
    expect(
      Object.keys(event?.properties ?? {}).filter(
        (name) => !(name.startsWith("$mcp_") || name === "$session_id")
      )
    ).toStrictEqual([]);
    expect(JSON.stringify(await answerOf(response))).toContain(WORKOUT_ID);
    expect(JSON.stringify(client.captured)).not.toContain(WORKOUT_ID);
  });

  it("flags a refused tool call as an error, with no error message", async () => {
    const { app, client, reported } = createAnalyticsApp({
      services: { logSet: () => Promise.resolve({ status: "not_found" }) },
    });

    await logSet(app);
    await client.flushed();

    expect(client.captured).toStrictEqual([
      expect.objectContaining({
        event: "$mcp_tool_call",
        properties: expect.objectContaining({ $mcp_is_error: true }),
      }),
    ]);
    expect(client.captured[0]?.properties).not.toHaveProperty(
      "$mcp_error_message"
    );
    // The ToolError's message names the set id the User sent
    expect(JSON.stringify(client.captured)).not.toContain(SET_ID);
    expect(reported).toStrictEqual([]);
  });

  it("flags an unexpected failure as an error with no message, and still reports it to Sentry only", async () => {
    const crash = new Error(SECRET_ERROR);

    const { app, client, reported } = createAnalyticsApp({
      services: { logSet: () => Promise.reject(crash) },
    });

    await logSet(app);
    await client.flushed();

    expect(client.captured).toStrictEqual([
      expect.objectContaining({
        event: "$mcp_tool_call",
        properties: expect.objectContaining({ $mcp_is_error: true }),
      }),
    ]);
    expect(JSON.stringify(client.captured)).not.toContain("db-7f3a9");
    expect(reported).toStrictEqual([crash]);
  });

  it("sends no event for tools/list", async () => {
    const { app, client } = createAnalyticsApp();

    await listTools(app, TOKEN);
    await client.flushed();

    expect(client.captured).toStrictEqual([]);
  });

  it("sends tool-call events only, with no person property, group or other property off the list", async () => {
    const { app, client } = createAnalyticsApp({
      services: {
        ...SERVICES,
        logSet: () => Promise.reject(new Error(SECRET_ERROR)),
      },
    });

    await logSet(app);
    await setNote(app);
    await callTool(app, "ping", TOKEN);
    await client.flushed(3);

    expect(client.captured.map(({ event }) => event)).toStrictEqual([
      "$mcp_tool_call",
      "$mcp_tool_call",
      "$mcp_tool_call",
    ]);

    for (const event of client.captured) {
      expect(event).not.toHaveProperty("groups");
      expect(Object.keys(event.properties ?? {})).not.toContain("$set");
      expect(Object.keys(event.properties ?? {})).not.toContain("$set_once");
      expect(Object.keys(event.properties ?? {})).not.toContain("$groups");
      expect(
        Object.keys(event.properties ?? {}).filter(
          (name) => !(name.startsWith("$mcp_") || name === "$session_id")
        )
      ).toStrictEqual([]);
    }
  });

  describe("sessions", () => {
    it("sends one initialize event as the verified User, with the Third-party app and the protocol version, and answers with a session header", async () => {
      const { app, client } = createAnalyticsApp();

      const response = await initializeAs(app, CHATGPT);
      await client.flushed();

      expect(response.status).toBe(200);
      expect(response.headers.get("Mcp-Session-Id")).toStrictEqual(
        expect.any(String)
      );
      expect(client.captured).toStrictEqual([
        expect.objectContaining({
          distinctId: "user_alice",
          event: "$mcp_initialize",
          properties: expect.objectContaining({
            $mcp_client_name: "openai-mcp",
            $mcp_client_version: "1.0.0",
            $mcp_protocol_version: "2025-06-18",
            $session_id: expect.any(String),
          }),
        }),
      ]);
    });

    it("sends the initialize event with nothing off the list and no person property", async () => {
      const { app, client } = createAnalyticsApp();

      await initializeAs(app, CHATGPT);
      await client.flushed();

      const [event] = client.captured;
      const names = Object.keys(event?.properties ?? {});

      expect(event).not.toHaveProperty("groups");
      expect(names).not.toContain("$set");
      expect(names).not.toContain("$set_once");
      expect(
        names.filter(
          (name) =>
            !(
              name.startsWith("$mcp_") ||
              name.startsWith("$lib") ||
              name === "$session_id" ||
              name === "$geoip_disable"
            )
        )
      ).toStrictEqual([]);
    });

    it("puts only a session id and the Third-party app in the token, nothing about the User", async () => {
      const { app } = createAnalyticsApp();

      const response = await initializeAs(app, CHATGPT);
      const token = response.headers.get("Mcp-Session-Id") ?? "";

      const payload: unknown = JSON.parse(
        Buffer.from(token, "base64url").toString("utf-8")
      );

      // sid: the session id; cn, cv: the app's name and version; pv: the
      // protocol version it negotiated
      expect(payload).toStrictEqual({
        cn: "openai-mcp",
        cv: "1.0.0",
        pv: "2025-06-18",
        sid: expect.any(String),
      });
      expect(token).not.toContain("user_alice");
      expect(JSON.stringify(payload)).not.toContain("user_alice");
    });

    it("gives a later tool call carrying the header the same session and the Third-party app's name and version", async () => {
      const { app, client } = createAnalyticsApp();

      const initialized = await initializeAs(app, CHATGPT);
      const session = initialized.headers.get("Mcp-Session-Id") ?? "";
      // A fresh server instance, as on another request
      const called = await logSetWith(app, { "Mcp-Session-Id": session });
      await client.flushed(2);

      expect(called.status).toBe(200);

      const [initializeEvent, toolCall] = client.captured;

      expect(toolCall).toStrictEqual(
        expect.objectContaining({
          distinctId: "user_alice",
          event: "$mcp_tool_call",
          properties: expect.objectContaining({
            $mcp_client_name: "openai-mcp",
            $mcp_client_version: "1.0.0",
            // The SDK names the replayed header "transport"
            $mcp_session_source: "transport",
            $session_id: initializeEvent?.properties?.$session_id,
          }),
        })
      );
    });

    it("takes a tool call's session from the conversation id in _meta first, and says so", async () => {
      const { app, client } = createAnalyticsApp();

      const initialized = await initializeAs(app, CLAUDE);
      const session = initialized.headers.get("Mcp-Session-Id") ?? "";

      const conversation = (id: string) =>
        logSetWith(
          app,
          { "Mcp-Session-Id": session, "User-Agent": "Claude-User" },
          { "com.anthropic/session": id }
        );

      await conversation("conv-abc");
      await conversation("conv-abc");
      await conversation("conv-xyz");
      await client.flushed(4);

      const [initializeEvent, ...calls] = client.captured;
      const sessions = calls.map(({ properties }) => properties?.$session_id);

      expect(
        calls.map(({ properties }) => properties?.$mcp_session_source)
      ).toStrictEqual([
        "client_metadata",
        "client_metadata",
        "client_metadata",
      ]);
      // One conversation is one session, another is another, and neither is
      // the token's
      expect({
        fromToken: sessions.includes(initializeEvent?.properties?.$session_id),
        otherConversation: sessions[2] === sessions[0],
        sameConversation: sessions[0] === sessions[1],
      }).toStrictEqual({
        fromToken: false,
        otherConversation: false,
        sameConversation: true,
      });
      // The app is still named, from the token
      expect(calls[0]?.properties).toMatchObject({
        $mcp_client_name: "Anthropic/ClaudeAI",
      });
      // The conversation id itself never leaves the server
      expect(JSON.stringify(client.captured)).not.toContain("conv-abc");
    });

    it.each([
      ["no header", {}],
      ["a header it never issued", { "Mcp-Session-Id": "not-a-fitme-token" }],
      [
        "a transport session id",
        { "Mcp-Session-Id": "6f1c2a52-8f4e-4b6a-9d61-0c2b5f0e4a11" },
      ],
    ])(
      "serves a tool call with %s and still sends its event",
      async (_, headers: Record<string, string>) => {
        const { app, client } = createAnalyticsApp();

        const response = await logSetWith(app, headers);
        await client.flushed();

        expect(response.status).toBe(200);
        await expect(readToolResult(response)).resolves.toMatchObject({
          isError: false,
        });
        expect(client.captured).toStrictEqual([
          expect.objectContaining({
            distinctId: "user_alice",
            event: "$mcp_tool_call",
            properties: expect.objectContaining({
              // A session of its own, never the header's value
              $mcp_session_source: "generated",
              $session_id: expect.not.stringMatching(/not-a-fitme|6f1c2a52/u),
            }),
          }),
        ]);
      }
    );

    it("answers initialize with no session header without analytics", async () => {
      const { app } = createAnalyticsApp({ analytics: null });

      const response = await initializeAs(app, CHATGPT);

      expect(response.status).toBe(200);
      expect(response.headers.get("Mcp-Session-Id")).toBeNull();
    });

    it.each(["GET", "DELETE"])(
      "answers %s with 405 for a client holding a session id",
      async (method) => {
        const { app, client } = createAnalyticsApp();

        const initialized = await initializeAs(app, CHATGPT);
        const session = initialized.headers.get("Mcp-Session-Id") ?? "";

        const response = await requestMethod(app, method, TOKEN, {
          "Mcp-Session-Id": session,
        });

        await client.flushed();

        expect(response.status).toBe(405);
        expect(response.headers.get("Allow")).toBe("POST");
        // The initialize event only
        expect(client.captured.map(({ event }) => event)).toStrictEqual([
          "$mcp_initialize",
        ]);
      }
    );
  });

  // 2026-07-28 has no initialize and no session header: every request names
  // its client itself
  describe("on protocol 2026-07-28", () => {
    const logSet2026 = (
      app: TestApp,
      meta: NonNullable<JSONRPCRequest["params"]>["_meta"] = {},
      headers: Record<string, string> = {}
    ) =>
      rpc2026(
        app,
        {
          method: "tools/call",
          params: { _meta: meta, arguments: LOG_SET_ARGS, name: "log_set" },
        },
        TOKEN,
        headers
      );

    it("sends a tool call with the Third-party app and version its own request names, and answers with no session header", async () => {
      const { app, client } = createAnalyticsApp();

      const response = await logSet2026(app, envelope("2026-07-28", CHATGPT));
      await client.flushed();

      expect(response.status).toBe(200);
      expect(response.headers.get("Mcp-Session-Id")).toBeNull();
      expect(client.captured).toStrictEqual([
        expect.objectContaining({
          distinctId: "user_alice",
          event: "$mcp_tool_call",
          properties: expect.objectContaining({
            $mcp_client_name: "openai-mcp",
            $mcp_client_version: "1.0.0",
            $mcp_input_keys: ["repsCompleted", "setId", "weightCompleted"],
            $mcp_is_error: false,
            $mcp_protocol_version: "2026-07-28",
            $mcp_session_source: "generated",
            $mcp_tool_name: "log_set",
          }),
        }),
      ]);
      expect(
        Object.keys(client.captured[0]?.properties ?? {}).filter(
          (name) => !(name.startsWith("$mcp_") || name === "$session_id")
        )
      ).toStrictEqual([]);
    });

    it("sends no argument value, no result and nothing off the list", async () => {
      const { app, client } = createAnalyticsApp();

      await logSet2026(app);
      await client.flushed();

      const sent = JSON.stringify(client.captured);

      expect(client.captured).toHaveLength(1);
      expect(
        [SET_ID, String(WEIGHT), NOTE].filter((value) => sent.includes(value))
      ).toStrictEqual([]);
      expect(client.captured[0]?.properties).not.toHaveProperty(
        "$mcp_client_capabilities"
      );
    });

    it("groups the calls of one conversation by the id in _meta", async () => {
      const { app, client } = createAnalyticsApp();

      const conversation = (id: string) =>
        logSet2026(
          app,
          { "com.anthropic/session": id },
          { "User-Agent": "Claude-User" }
        );

      await conversation("conv-abc");
      await conversation("conv-abc");
      await conversation("conv-xyz");
      await client.flushed(3);

      const [first, second, other] = client.captured.map(
        ({ properties }) => properties
      );

      expect(first?.$mcp_session_source).toBe("client_metadata");
      expect(second?.$session_id).toBe(first?.$session_id);
      expect(other?.$session_id).not.toBe(first?.$session_id);
      expect(JSON.stringify(client.captured)).not.toContain("conv-abc");
    });

    it("sends no event for discovery or the tool list, and leaves every answer as it is without analytics", async () => {
      const send = async (app: TestApp) => [
        await answerOf(
          await rpc2026(app, { method: "server/discover" }, TOKEN)
        ),
        await answerOf(await rpc2026(app, { method: "tools/list" }, TOKEN)),
        await answerOf(await logSet2026(app)),
      ];

      const { app, client } = createAnalyticsApp();

      const on = await send(app);
      const off = await send(createAnalyticsApp({ analytics: null }).app);
      await client.flushed(3);

      expect(on.map(({ status }) => status)).toStrictEqual([200, 200, 200]);
      expect(on).toStrictEqual(off);
      expect(client.captured.map(({ event }) => event)).toStrictEqual([
        "$mcp_tool_call",
      ]);
    });
  });

  it("sends the deployment's commit as the server build", async () => {
    const { app, client } = createAnalyticsApp({ serverBuild: "4be4eefb" });

    await logSet(app);
    await client.flushed();

    expect(client.captured[0]?.properties).toMatchObject({
      $mcp_server_build: "4be4eefb",
    });
  });

  it("leaves the tool list and every tool result exactly as they are without analytics", async () => {
    const send = async (app: TestApp) => [
      await answerOf(await initialize(app, TOKEN)),
      await answerOf(await listTools(app, TOKEN)),
      await answerOf(await logSet(app)),
      await answerOf(await setNote(app)),
      await answerOf(await callTool(app, "ping", TOKEN)),
    ];

    const on = await send(createAnalyticsApp().app);
    const off = await send(createAnalyticsApp({ analytics: null }).app);

    expect(on).toStrictEqual(off);
  });

  it("answers as usual and reports nothing when capturing throws", async () => {
    const client = new RecordingPostHog({
      capture: new Error("PostHog is down"),
    });

    const { app, logged, reported } = createAnalyticsApp({ client });

    const expected = await answerOf(
      await logSet(createAnalyticsApp({ analytics: null }).app)
    );

    const response = await logSet(app);
    await client.flushed();

    await expect(answerOf(response)).resolves.toStrictEqual(expected);
    expect(reported).toStrictEqual([]);
    expect(logged.join("\n")).toContain("PostHog is down");
  });

  it("answers as usual and reports nothing when the flush rejects", async () => {
    const client = new RecordingPostHog({
      flush: new Error("PostHog is down"),
    });

    const { app, firstLog, logged, reported } = createAnalyticsApp({
      client,
    });

    const expected = await answerOf(
      await logSet(createAnalyticsApp({ analytics: null }).app)
    );

    const response = await logSet(app);
    await firstLog;

    await expect(answerOf(response)).resolves.toStrictEqual(expected);
    expect(reported).toStrictEqual([]);
    expect(logged.join("\n")).toContain("PostHog is down");
  });

  describe("on the console", () => {
    /** Spies on both console levels; `warned` resolves on the first warning. */
    const spyOnConsole = () => {
      let warnedOnce: () => void = () => undefined;

      const warned = new Promise<void>((resolve) => {
        warnedOnce = resolve;
      });

      const debug = vi.spyOn(console, "debug").mockImplementation(() => {
        // Kept out of the test output
      });

      const warn = vi.spyOn(console, "warn").mockImplementation(() => {
        warnedOnce();
      });

      return { debug, warn, warned };
    };

    it("logs no warning for a request where nothing failed, and keeps the SDK's info lines at debug level", async () => {
      const { debug, warn } = spyOnConsole();
      const { app, client } = createAnalyticsApp({ defaultLogger: true });

      const initialized = await initializeAs(app, CHATGPT);
      const response = await logSet(app);
      await client.flushed(2);

      expect(initialized.status).toBe(200);
      expect(response.status).toBe(200);
      expect(client.captured).toHaveLength(2);
      expect(warn).not.toHaveBeenCalled();
      expect(debug).toHaveBeenCalledWith(
        "[posthog-mcp] Successfully set up listener for new tool registrations"
      );
    });

    it("still logs a failed send as a warning, and reports nothing", async () => {
      const { warn, warned } = spyOnConsole();

      const client = new RecordingPostHog({
        flush: new Error("PostHog is down"),
      });

      const { app, reported } = createAnalyticsApp({
        client,
        defaultLogger: true,
      });

      const response = await logSet(app);
      await warned;

      expect(response.status).toBe(200);
      expect(reported).toStrictEqual([]);
      expect(warn).toHaveBeenCalledWith(
        expect.stringMatching(/^\[posthog-mcp\] .*PostHog is down/u)
      );
    });
  });

  it("answers without waiting for the flush", async () => {
    const client = new RecordingPostHog({ flush: "hang" });
    const { app } = createAnalyticsApp({ client });

    const response = await logSet(app);

    expect(response.status).toBe(200);
    // The flush was started, and the answer came while it still hangs
    await client.flushed();
    expect(client.captured).toHaveLength(1);
  });

  describe("from the environment", () => {
    it("builds no PostHog client and captures nothing without POSTHOG_PROJECT_API_KEY", async () => {
      const capture = vi.spyOn(PostHog.prototype, "capture");
      const flush = vi.spyOn(PostHog.prototype, "flush");

      expect(analyticsFromEnv({ POSTHOG_PROJECT_API_KEY: "" })).toBeUndefined();
      expect(analyticsFromEnv({})).toBeUndefined();

      // Left out, the app takes its analytics from the environment
      const app = createApp({
        createServices: () => fakeServices(SERVICES),
        identifyUser: () => undefined,
        logRequests: false,
        reportError: () => Promise.resolve(),
      });

      const response = await logSet(app);

      expect(response.status).toBe(200);
      expect(capture).not.toHaveBeenCalled();
      expect(flush).not.toHaveBeenCalled();
    });

    it("sends on US Cloud with the key, as the deployment's commit", async () => {
      const captured: unknown[] = [];
      let flushed: () => void = () => undefined;

      const flushedOnce = new Promise<void>((resolve) => {
        flushed = resolve;
      });

      vi.spyOn(PostHog.prototype, "capture").mockImplementation(
        function capture(this: PostHog, message) {
          captured.push({ host: this.host, message });
        }
      );
      vi.spyOn(PostHog.prototype, "flush").mockImplementation(() => {
        flushed();

        return Promise.resolve();
      });

      const app = createApp({
        analytics: analyticsFromEnv({
          POSTHOG_PROJECT_API_KEY: "phc_test",
          VERCEL_GIT_COMMIT_SHA: "4be4eefb",
        }),
        createServices: () => fakeServices(SERVICES),
        identifyUser: () => undefined,
        logRequests: false,
        reportError: () => Promise.resolve(),
      });

      await logSet(app);
      await flushedOnce;

      expect(captured).toStrictEqual([
        {
          host: "https://us.i.posthog.com",
          message: expect.objectContaining({
            distinctId: "user_alice",
            event: "$mcp_tool_call",
            properties: expect.objectContaining({
              $mcp_server_build: "4be4eefb",
            }),
          }),
        },
      ]);
    });
  });
});

describe(toAllowedEvent, () => {
  const event = (
    name: string,
    properties: Parameters<typeof toAllowedEvent>[0]["properties"]
  ) => ({
    distinct_id: "user_alice",
    event: name,
    properties,
    timestamp: "2026-12-01T10:30:00.000Z",
    type: "capture" as const,
  });

  it("drops an event that isn't listed whole", () => {
    expect(toAllowedEvent(event("$exception", {}))).toBeNull();
    expect(toAllowedEvent(event("$mcp_tools_list", {}))).toBeNull();
    expect(toAllowedEvent(event("$mcp_input_required", {}))).toBeNull();
    expect(toAllowedEvent(event("$mcp_unknown_tool", {}))).toBeNull();
    expect(toAllowedEvent(event("$mcp_something_new", {}))).toBeNull();
  });

  it("keeps the listed properties and the event's own fields, and removes every other property", () => {
    const listed = {
      $geoip_disable: true,
      $lib: "posthog-node-mcp",
      $lib_version: "1.16.3",
      $mcp_client_name: "ChatGPT",
      $mcp_client_user_agent: "openai-mcp/1.0.0 (ChatGPT)",
      $mcp_client_version: "1.0.0",
      $mcp_duration_ms: 12,
      $mcp_error_type: "tool_error",
      $mcp_input_keys: ["setId"],
      $mcp_interface: "tools",
      $mcp_is_error: true,
      $mcp_protocol_version: "2025-06-18",
      $mcp_server_build: "4be4eefb",
      $mcp_server_name: "fitme",
      $mcp_server_version: "0.4.0",
      $mcp_session_source: "transport",
      $mcp_source: "posthog_mcp_analytics",
      $mcp_tool_name: "log_set",
      $mcp_vendor_client: "openai",
      $session_id: "ses_1",
    };

    expect(
      toAllowedEvent(
        event("$mcp_tool_call", {
          ...listed,
          $groups: { team: "fitme" },
          $mcp_conversation_id: "conv_1",
          $mcp_error_message: SECRET_ERROR,
          $mcp_error_status: 500,
          $mcp_input_request_methods: ["elicitation/create"],
          $mcp_input_requests: { confirm: { method: "elicitation/create" } },
          $mcp_input_responses: { confirm: "accept" },
          $mcp_intent: "Logging a heavy set",
          $mcp_llm_model: "gpt-5.2",
          $mcp_parameters: LOG_SET_ARGS,
          $mcp_resource_name: "log_set",
          $mcp_response: NOTE,
          $mcp_tool_description: "Records a set",
          $mcp_whatever_comes_next: "value",
          $set: { email: "alice@example.com" },
          $set_once: { name: "Alice" },
        })
      )
    ).toStrictEqual(event("$mcp_tool_call", listed));
  });
});
