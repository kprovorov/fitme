import { instrument } from "@posthog/mcp";
import type { BeforeSendFn, MCPAnalyticsOptions } from "@posthog/mcp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAnalytics } from "../analytics.js";
import { createApp } from "../create-app.js";
import { SET_ID, fakeServices, recordingReporter } from "./harness.js";
import {
  callTool,
  clerkToken,
  readMessage,
  signInAs,
  stubAppEnv,
} from "./http-harness.js";
import { RecordingPostHog } from "./recording-posthog.js";

type CaptureEvent = Parameters<BeforeSendFn>[0];

/** Every event the SDK built, before the allowlist saw it. */
const built: CaptureEvent[] = [];

// The real SDK, with each instrumentation's options recorded and its
// `beforeSend` wrapped, so a test sees what the SDK builds before the
// allowlist removes anything
vi.mock(import("@posthog/mcp"), async (importActual) => {
  const actual = await importActual();

  return {
    ...actual,
    instrument: vi.fn<typeof actual.instrument>((server, client, options) => {
      const { beforeSend } = options ?? {};

      return actual.instrument(server, client, {
        ...options,
        beforeSend: (event) => {
          built.push(structuredClone(event));

          return beforeSend ? beforeSend(event) : event;
        },
      });
    }),
  };
});

const WEIGHT = 187.25;

const LOG_SET_ARGS = {
  repsCompleted: 7,
  setId: SET_ID,
  weightCompleted: WEIGHT,
};

const TOKEN = clerkToken("user_alice");

/** What the options set off would have the SDK build. */
const CONTENT_PROPERTIES = new Set(["$mcp_parameters", "$mcp_response"]);

/** Recognisable values of the call and its result: none may be built. */
const VALUES = [SET_ID, String(WEIGHT)];

const valuesIn = (value: unknown) => {
  const text = JSON.stringify(value);

  return VALUES.filter((candidate) => text.includes(candidate));
};

const contentPropertiesOf = (event: CaptureEvent | undefined) =>
  Object.keys(event?.properties ?? {}).filter((name) =>
    CONTENT_PROPERTIES.has(name)
  );

const LOGGED_SET = {
  id: SET_ID,
  logged_at: "2026-12-01T10:30:00+00:00",
  note: null,
  order: 1,
  reps_completed: 7,
  reps_recommended: 8,
  rest_recommended: 90,
  weight_completed: WEIGHT,
  weight_recommended: 185,
};

const appWith = (logSet: () => Promise<unknown>) => {
  const client = new RecordingPostHog();
  const { reportError } = recordingReporter();

  const app = createApp({
    analytics: createAnalytics({ client, logger: () => undefined }),
    createServices: () =>
      fakeServices({ logSet } as Parameters<typeof fakeServices>[0]),
    identifyUser: () => undefined,
    logRequests: false,
    reportError,
  });

  return { app, client };
};

const optionsOf = (): MCPAnalyticsOptions | undefined =>
  vi.mocked(instrument).mock.calls.at(-1)?.[2];

describe("the MCP analytics SDK's options", () => {
  beforeEach(() => {
    stubAppEnv();
    vi.stubEnv("POSTHOG_PROJECT_API_KEY", "");
    signInAs("user_alice");
    built.length = 0;
    vi.mocked(instrument).mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("sets every option touching content or the tool contract off explicitly", async () => {
    const { app, client } = appWith(() =>
      Promise.resolve({ set: LOGGED_SET, status: "logged" })
    );

    await callTool(app, "log_set", TOKEN, LOG_SET_ARGS);
    await client.flushed();

    expect(optionsOf()).toMatchObject({
      captureErrorMessages: false,
      captureModel: false,
      captureParameters: false,
      captureResponses: false,
      collectFeedback: false,
      context: false,
      enableConversationId: false,
      enableExceptionAutocapture: false,
      reportMissing: false,
      sendInitializeEvent: true,
      sendToolsListEvent: false,
    });
  });

  it("has the SDK build no argument value or result for a logged set", async () => {
    const { app, client } = appWith(() =>
      Promise.resolve({ set: LOGGED_SET, status: "logged" })
    );

    const answer = await readMessage(
      await callTool(app, "log_set", TOKEN, LOG_SET_ARGS)
    );

    await client.flushed();

    // Each value is in the result the Third-party app got back...
    expect(valuesIn(answer)).toStrictEqual(VALUES);
    expect(built).toHaveLength(1);
    expect(contentPropertiesOf(built[0])).toStrictEqual([]);
    // ...and none in what the SDK built
    expect(valuesIn(built)).toStrictEqual([]);
  });

  it("has the SDK build no error text, which here names the set", async () => {
    const { app, client } = appWith(() =>
      Promise.resolve({ status: "not_found" })
    );

    const answer = await readMessage(
      await callTool(app, "log_set", TOKEN, LOG_SET_ARGS)
    );

    await client.flushed();

    // The refusal the Third-party app got back names the set id...
    expect(valuesIn(answer)).toContain(SET_ID);
    // ...while the event's error text names only the tool
    expect(built[0]?.properties).toMatchObject({
      $mcp_error_message: "Tool log_set returned an error",
      $mcp_is_error: true,
    });
    expect(contentPropertiesOf(built[0])).toStrictEqual([]);
    expect(valuesIn(built)).toStrictEqual([]);
  });
});
