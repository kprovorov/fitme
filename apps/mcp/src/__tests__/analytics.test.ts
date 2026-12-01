import { PostHog } from "posthog-node";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  allowedEvent,
  analyticsFromEnv,
  createAnalytics,
} from "../analytics.js";
import type { Analytics } from "../analytics.js";
import { createApp } from "../create-app.js";
import type { UserServices } from "../services.js";
import { SET_ID, fakeServices, recordingReporter } from "./harness.js";
import {
  CLERK_API_URL,
  PUBLISHABLE_KEY,
  acceptedTokens,
  callTool,
  clerkFetch,
  clerkToken,
  initialize,
  listTools,
  readMessage,
  signInAs,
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
  serverBuild,
  services = SERVICES,
}: {
  /** Overrides the analytics built over `client`; `null` turns them off. */
  analytics?: Analytics | null;
  client?: RecordingPostHog;
  serverBuild?: string;
  services?: Partial<UserServices>;
} = {}) => {
  const { reportError, reported } = recordingReporter();
  const logged: string[] = [];

  const app = createApp({
    analytics:
      analytics === undefined
        ? createAnalytics({
            client,
            logger: (message) => {
              logged.push(message);
            },
            serverBuild,
          })
        : analytics,
    createServices: () => fakeServices(services),
    identifyUser: () => undefined,
    logRequests: false,
    reportError,
  });

  return { app, client, logged, reported };
};

const TOKEN = clerkToken("user_alice");

const logSet = (app: TestApp) => callTool(app, "log_set", TOKEN, LOG_SET_ARGS);

const setNote = (app: TestApp) =>
  callTool(app, "set_exercise_note", TOKEN, NOTE_ARGS);

/** Every request below answers JSON: its status and body, for comparing. */
const answerOf = async (response: Response) => ({
  body: await readMessage(response),
  status: response.status,
});

describe("MCP usage analytics", () => {
  beforeEach(() => {
    vi.stubEnv("CLERK_SECRET_KEY", "sk_test_secret");
    vi.stubEnv("CLERK_PUBLISHABLE_KEY", PUBLISHABLE_KEY);
    vi.stubEnv(
      "FITME_DATABASE_URL",
      "postgresql://fitme.test:secret@127.0.0.1:1/postgres?application_name=mcp"
    );
    vi.stubEnv("MCP_PUBLIC_URL", "");
    vi.stubEnv("CLERK_API_URL", CLERK_API_URL);
    vi.stubEnv("POSTHOG_PROJECT_API_KEY", "");
    vi.stubGlobal("fetch", clerkFetch);
    acceptedTokens.clear();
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

  it("sends no event for initialize or tools/list", async () => {
    const { app, client } = createAnalyticsApp();

    await initialize(app, TOKEN);
    await listTools(app, TOKEN);
    await client.flushed(2);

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

    const { app, reported } = createAnalyticsApp({ client });

    const expected = await answerOf(
      await logSet(createAnalyticsApp({ analytics: null }).app)
    );

    const response = await logSet(app);
    await client.flushed();

    await expect(answerOf(response)).resolves.toStrictEqual(expected);
    expect(reported).toStrictEqual([]);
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

describe(allowedEvent, () => {
  const event = (
    name: string,
    properties: Parameters<typeof allowedEvent>[0]["properties"]
  ) => ({
    distinct_id: "user_alice",
    event: name,
    properties,
    timestamp: "2026-12-01T10:30:00.000Z",
    type: "capture" as const,
  });

  it("drops an event that isn't listed whole", () => {
    expect(allowedEvent(event("$exception", {}))).toBeNull();
    expect(allowedEvent(event("$mcp_initialize", {}))).toBeNull();
    expect(allowedEvent(event("$mcp_tools_list", {}))).toBeNull();
    expect(allowedEvent(event("$mcp_something_new", {}))).toBeNull();
  });

  it("keeps the listed properties and the event's own fields, and removes every other property", () => {
    const listed = {
      $geoip_disable: true,
      $lib: "posthog-node-mcp",
      $lib_version: "1.10.0",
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
      $mcp_server_version: "0.2.0",
      $mcp_session_source: "transport",
      $mcp_source: "posthog_mcp_analytics",
      $mcp_tool_name: "log_set",
      $mcp_vendor_client: "openai",
      $session_id: "ses_1",
    };

    expect(
      allowedEvent(
        event("$mcp_tool_call", {
          ...listed,
          $groups: { team: "fitme" },
          $mcp_conversation_id: "conv_1",
          $mcp_error_message: SECRET_ERROR,
          $mcp_intent: "Logging a heavy set",
          $mcp_llm_model: "gpt-5.2",
          $mcp_parameters: LOG_SET_ARGS,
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
