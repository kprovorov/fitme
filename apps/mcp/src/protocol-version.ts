import {
  isInitializeRequest,
  isLegacyRequest,
  readRequestBody,
  SUPPORTED_PROTOCOL_VERSIONS,
} from "@modelcontextprotocol/server";
import type { ProtocolEra } from "@modelcontextprotocol/server";

/**
 * The body's JSON, read from a clone and within the SDK's own size limit;
 * `undefined` for one over it or one that isn't JSON, which the SDK answers.
 */
const readJson = async (request: Request): Promise<unknown> => {
  try {
    const read = await readRequestBody(request.clone());

    return read.tooLarge ? undefined : JSON.parse(read.text);
  } catch {
    return undefined;
  }
};

// The first version without a handshake. Versions are dates, which the SDK
// too compares as text
const FIRST_MODERN_VERSION = "2026-07-28";

// The transport's own limit, which the SDK doesn't export; `app.test.ts` holds
// the answers equal
const MAX_BATCH_SIZE = 100;

const versionHeader = (request: Request) =>
  request.headers.get("mcp-protocol-version");

const holdsInitialize = (body: unknown): boolean => {
  const messages: unknown[] = Array.isArray(body) ? body : [body];

  return messages.some((message) => isInitializeRequest(message));
};

/** How the endpoint serves a request. */
export interface RequestEra {
  era: ProtocolEra;
  /**
   * Whether an older client's version is what decides its answer: not for an
   * `initialize`, which negotiates it, nor for a body the transport refuses
   * before it looks at the version (not JSON, or a batch over its limit).
   */
  isVersionChecked: boolean;
}

/**
 * Which kind of client sent the request: `modern` for protocol 2026-07-28,
 * whose every request says so in its body (the `_meta` envelope), `legacy`
 * for the versions before it. The SDK decides, but for two: `initialize` is
 * an older client's whatever the `Mcp-Protocol-Version` header says, since
 * only they have it, and any other request whose header names 2026-07-28 or
 * later is `modern` even when its body can't say so (not JSON, a batch), so
 * its client is told what is wrong with the body, never that a version the
 * server supports isn't.
 */
export const eraOf = async (request: Request): Promise<RequestEra> => {
  const body = await readJson(request);

  if (holdsInitialize(body)) {
    return { era: "legacy", isVersionChecked: false };
  }

  const isModern =
    (versionHeader(request) ?? "") >= FIRST_MODERN_VERSION ||
    !(await isLegacyRequest(request, body));

  return {
    era: isModern ? "modern" : "legacy",
    isVersionChecked:
      body !== undefined &&
      !(Array.isArray(body) && body.length > MAX_BATCH_SIZE),
  };
};

/**
 * The transport's own 400 for an older client whose `Mcp-Protocol-Version`
 * the SDK doesn't support, or `undefined` for one it does. It is answered
 * before the transport sees the request: the transport raises it through
 * `onerror`, which Sentry's MCP integration reports as an unhandled error,
 * although it's the client's version negotiation (FIT-561). A 2026-07-28
 * client's version is the SDK handler's to check, which raises nothing.
 */
export const unsupportedVersionAnswer = (
  request: Request
): Response | undefined => {
  const version = versionHeader(request);

  if (version === null || SUPPORTED_PROTOCOL_VERSIONS.includes(version)) {
    return undefined;
  }

  const message = `Bad Request: Unsupported protocol version: ${version} (supported versions: ${SUPPORTED_PROTOCOL_VERSIONS.join(", ")})`;

  return Response.json(
    { error: { code: -32_000, message }, id: null, jsonrpc: "2.0" },
    { status: 400 }
  );
};
