import type { McpServer } from "@modelcontextprotocol/server";
import { instrument } from "@posthog/mcp";
import type { BeforeSendFn, MCPAnalyticsOptions } from "@posthog/mcp";
import { PostHog } from "posthog-node";

/**
 * MCP usage analytics (ADR 0028): one `$mcp_tool_call` event per tool call
 * and one `$mcp_initialize` event per handshake, through PostHog's MCP
 * analytics SDK, carrying metadata only. ADR 0028 says why every option below
 * that touches content or the tool contract is off.
 *
 * For a client before protocol 2026-07-28, the SDK also answers `initialize`
 * with an `Mcp-Session-Id` header: a token carrying a session id and the
 * Third-party app's name and version (and the protocol version), nothing
 * about the User. The server builds a fresh instance per request, so the one
 * serving a later tool call never saw the handshake; the client replays the
 * header, and the SDK reads the app and the session back from it. The server
 * stores nothing and checks no session, so a request without the header, or
 * with one that isn't such a token, is served as any other, its event in a
 * session of its own. The token is unsigned (the SDK's design): a client can
 * forge one, but it only holds what the client already reports about itself
 * at `initialize`. A tool call naming its conversation in `_meta` (ChatGPT's `openai/session`, Claude's
 * `com.anthropic/session`) takes its session from that first, as
 * `$mcp_session_source` says.
 *
 * A 2026-07-28 client makes no handshake and holds no session: each request
 * names its app and version itself, so there's no `$mcp_initialize` event and
 * no header, and a call naming no conversation is a session of its own.
 */

// The project lives on US Cloud (ADR 0026): the host is fixed
const POSTHOG_HOST = "https://us.i.posthog.com";

/** The events that may leave the server. */
const ALLOWED_EVENTS: ReadonlySet<string> = new Set([
  "$mcp_initialize",
  "$mcp_tool_call",
]);

/**
 * The properties that may leave the server, as `@posthog/mcp` 1.16.3 names
 * them. Everything else is removed, whatever a later release adds: argument
 * values (`$mcp_parameters`), the result (`$mcp_response`), the error message,
 * the tool's description, intent, model, conversation id, an `input_required`
 * round's requests and answers, `$set`, `$set_once` and groups among them.
 */
const ALLOWED_PROPERTIES: ReadonlySet<string> = new Set([
  "$mcp_source",
  "$mcp_tool_name",
  "$mcp_input_keys",
  "$mcp_duration_ms",
  "$mcp_is_error",
  "$mcp_error_type",
  "$mcp_server_name",
  "$mcp_server_version",
  "$mcp_server_build",
  "$mcp_client_name",
  "$mcp_client_version",
  "$mcp_client_user_agent",
  "$mcp_vendor_client",
  "$mcp_protocol_version",
  "$mcp_interface",
  "$session_id",
  "$mcp_session_source",
  "$lib",
  "$lib_version",
  "$geoip_disable",
]);

type CaptureEvent = Parameters<BeforeSendFn>[0];

/**
 * The allowlist, applied to every event just before the SDK hands it to the
 * PostHog client: an event that isn't listed is dropped whole (`null`), and a
 * property that isn't listed is removed. The event's own fields (its name,
 * distinct id and timestamp) stay.
 */
export const toAllowedEvent = (event: CaptureEvent): CaptureEvent | null => {
  if (!ALLOWED_EVENTS.has(event.event)) {
    return null;
  }

  return {
    ...event,
    properties: Object.fromEntries(
      Object.entries(event.properties).filter(([name]) =>
        ALLOWED_PROPERTIES.has(name)
      )
    ),
  };
};

/** What the endpoint's handler flushes once a request has been answered. */
export interface RequestAnalytics {
  /** Resolves once the request's events are handed over; never rejects. */
  flush: () => Promise<void>;
}

export interface Analytics {
  /**
   * Instruments a request's fresh server: its tool calls are captured as
   * `userId`, the User id of the request's verified Clerk token.
   */
  instrument: (server: McpServer, userId: string) => RequestAnalytics;
}

interface CreateAnalyticsOptions {
  /** The instance's one PostHog client. */
  client: PostHog;
  /**
   * Where the SDK logs. Defaults to the console: what went wrong as a
   * warning, its info lines at debug level.
   */
  logger?: (message: string) => void;
  /** The deployment's commit, sent as `$mcp_server_build` when there is one. */
  serverBuild?: string | undefined;
}

/**
 * What the SDK logs when nothing went wrong, as `@posthog/mcp` 1.16.3 words
 * it: its logger has no levels, so these lines are told apart by their text.
 * It logs this one as it instruments each request's fresh server. Anything
 * else, a failed send among it, is a warning, so a line a later release adds
 * or rewords is never hidden.
 */
const INFO_MESSAGES: ReadonlySet<string> = new Set([
  "Successfully set up listener for new tool registrations",
]);

const logToConsole = (message: string) => {
  // The SDK logs every event it hands over too, ids and timings only
  if (message.startsWith("Captured PostHog event ")) {
    return;
  }

  if (INFO_MESSAGES.has(message)) {
    console.debug(`[posthog-mcp] ${message}`);

    return;
  }

  console.warn(`[posthog-mcp] ${message}`);
};

export const createAnalytics = ({
  client,
  logger = logToConsole,
  serverBuild,
}: CreateAnalyticsOptions): Analytics => {
  // Each one set explicitly, those off by default too: a later release may
  // change a default
  const options: MCPAnalyticsOptions = {
    beforeSend: toAllowedEvent,
    // The error's text, the argument values and the result: never built, so
    // the allowlist isn't the only thing keeping them from PostHog
    captureErrorMessages: false,
    captureModel: false,
    captureParameters: false,
    captureResponses: false,
    collectFeedback: false,
    context: false,
    enableConversationId: false,
    enableExceptionAutocapture: false,
    logger,
    reportMissing: false,
    // One event per handshake, for PostHog's users and sessions tiles
    sendInitializeEvent: true,
    sendToolsListEvent: false,
  };

  if (serverBuild) {
    options.serverBuild = serverBuild;
  }

  return {
    instrument: (server, userId) =>
      instrument(server, client, {
        ...options,
        // The verified User only: no person properties and no groups, since
        // the mobile app owns the User's email and name on that person
        identify: () => Promise.resolve({ distinctId: userId }),
      }),
  };
};

/**
 * The analytics of an instance: one PostHog client on US Cloud built from
 * `POSTHOG_PROJECT_API_KEY`, or none without it, so local runs, previews,
 * tests and CI send nothing.
 */
export const analyticsFromEnv = (
  env: Record<string, string | undefined> = process.env
): Analytics | undefined => {
  const key = env.POSTHOG_PROJECT_API_KEY?.trim();

  if (!key) {
    return undefined;
  }

  const client = new PostHog(key, { host: POSTHOG_HOST });

  // posthog-node 6 reports a failed delivery here: logged, never thrown
  client.on("error", (error: unknown) => {
    logToConsole(`Failed to send PostHog events: ${String(error)}`);
  });

  return createAnalytics({
    client,
    serverBuild: env.VERCEL_GIT_COMMIT_SHA?.trim() || undefined,
  });
};
