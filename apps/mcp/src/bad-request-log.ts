import {
  INVALID_PARAMS,
  INVALID_REQUEST,
  PARSE_ERROR,
  ProtocolErrorCode,
} from "@modelcontextprotocol/server";
import type { MiddlewareHandler } from "hono";
import { z } from "zod";

/** The `event` every bad request line carries, to find them in the logs. */
export const BAD_REQUEST_EVENT = "mcp_bad_request";

/**
 * Why the endpoint answered 400, a closed set: a client on a protocol version
 * the SDK doesn't support, a 2026-07-28 request whose headers and body
 * disagree (or that lacks a required header), one whose body doesn't say its
 * version and client as it must (the `_meta` envelope), a batch over the
 * transport's limit, a body that isn't JSON, or any other 400 the SDK answers.
 */
export type BadRequestReason =
  | "batch_too_large"
  | "header_mismatch"
  | "invalid_envelope"
  | "invalid_json"
  | "transport_other"
  | "unsupported_protocol_version";

// Both are the client's own text: cut, so a line stays one short line
const MAX_USER_AGENT_LENGTH = 256;
const MAX_PROTOCOL_VERSION_LENGTH = 64;

// The SDK's messages for each, as its older clients' transport writes them (and
// `unsupportedVersionAnswer` copies the first)
const UNSUPPORTED_PROTOCOL_VERSION =
  "Bad Request: Unsupported protocol version";

const BATCH_TOO_LARGE = "Invalid Request: Batch must not exceed";

// The transport's words, then its 2026-07-28 handler's
const INVALID_JSON: ReadonlySet<string> = new Set([
  "Parse error: Invalid JSON",
  "Parse error: the request body is not valid JSON",
]);

// The one code of these the SDK doesn't export
const HEADER_MISMATCH = -32_020;

// What the SDK answers a 2026-07-28 client, told apart by code. Invalid params
// are a 400 for the envelope only: a tool's are a 200
const REASON_BY_CODE: ReadonlyMap<number, BadRequestReason> = new Map([
  [HEADER_MISMATCH, "header_mismatch"],
  [
    ProtocolErrorCode.UnsupportedProtocolVersion,
    "unsupported_protocol_version",
  ],
  [INVALID_PARAMS, "invalid_envelope"],
]);

/** The reasons about the version a client named, whose line carries it. */
const VERSION_REASONS: ReadonlySet<BadRequestReason> = new Set([
  "header_mismatch",
  "invalid_envelope",
  "unsupported_protocol_version",
]);

/** The JSON-RPC error answer, as far as the reason needs it. */
const ErrorAnswer = z.object({
  error: z.object({ code: z.number(), message: z.string() }),
});

type JsonRpcError = z.infer<typeof ErrorAnswer>["error"];

/** The JSON-RPC error an answer carries, if it carries one. */
const errorOf = async (response: Response): Promise<JsonRpcError | null> => {
  try {
    const parsed = ErrorAnswer.safeParse(await response.clone().json());

    return parsed.success ? parsed.data.error : null;
  } catch {
    return null;
  }
};

/** Why a 400 was answered, read from the JSON-RPC error it carries. */
export const badRequestReason = async (
  response: Response
): Promise<BadRequestReason> => {
  const error = await errorOf(response);

  if (error === null) {
    return "transport_other";
  }

  if (error.message.startsWith(UNSUPPORTED_PROTOCOL_VERSION)) {
    return "unsupported_protocol_version";
  }

  if (
    error.code === INVALID_REQUEST &&
    error.message.startsWith(BATCH_TOO_LARGE)
  ) {
    return "batch_too_large";
  }

  // Not "Parse error: Invalid JSON-RPC message", which is JSON
  if (error.code === PARSE_ERROR && INVALID_JSON.has(error.message)) {
    return "invalid_json";
  }

  return REASON_BY_CODE.get(error.code) ?? "transport_other";
};

const cut = (text: string | undefined, length: number): string | null =>
  text === undefined ? null : text.slice(0, length);

interface BadRequestLine {
  event: typeof BAD_REQUEST_EVENT;
  protocol_version?: string | null;
  reason: BadRequestReason;
  user_agent: string | null;
}

/**
 * Logs one line for every 400 the MCP endpoint answers, since none of them
 * reaches Sentry (FIT-1267): its reason, the version the client sent when
 * the reason is about one, and the client's user agent. Nothing else:
 * never the body, the arguments, the token or the User id. The answer itself
 * is left as it is. Registered first on the endpoint, so it sees whatever
 * answered, the endpoint itself or the SDK.
 */
export const logBadRequests: MiddlewareHandler = async (c, next) => {
  await next();

  if (c.res.status !== 400) {
    return;
  }

  const reason = await badRequestReason(c.res);

  const line: BadRequestLine = {
    event: BAD_REQUEST_EVENT,
    reason,
    user_agent: cut(c.req.header("user-agent"), MAX_USER_AGENT_LENGTH),
  };

  if (VERSION_REASONS.has(reason)) {
    line.protocol_version = cut(
      c.req.header("mcp-protocol-version"),
      MAX_PROTOCOL_VERSION_LENGTH
    );
  }

  console.warn(JSON.stringify(line));
};
