/// <reference types="node" />

/**
 * The backend proxy: a development-only Metro middleware that forwards
 * `/__backend/<name>/…` to a backend running on this machine, so an app whose
 * JS comes from Metro over a tunnel (a cloud simulator, which can't reach this
 * machine's `localhost`) reaches the backends through that same tunnel.
 *
 * The backends come from `FITME_BACKEND_PROXY`, comma-separated
 * `<name>=<origin>` pairs (`api=http://127.0.0.1:52811,arnold=http://127.0.0.1:3005`);
 * unset, Metro gets no middleware at all. The app points at a backend with a
 * path instead of an origin (`EXPO_PUBLIC_API_URL=/__backend/api`), which
 * `lib/backend-url.ts` resolves against the origin its bundle came from.
 *
 * Bodies are piped both ways, never buffered, so Arnold's NDJSON stream
 * arrives as it's written.
 */

import http from "node:http";
import https from "node:https";
import { pipeline } from "node:stream/promises";

export const BACKEND_PROXY_PREFIX = "/__backend/";

/**
 * @typedef {(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, next: (error?: unknown) => void) => void} Middleware
 */

const NAME = /^[a-z][a-z0-9-]*$/u;

/** An IPv6 host's brackets, which `URL.hostname` keeps and Node's requests refuse. */
const IPV6_BRACKETS = /^\[|\]$/gu;

/**
 * Hop-by-hop headers (RFC 9110, 7.6.1) and `host`, which the request to the
 * backend sets itself.
 */
const DROPPED_HEADERS = new Set([
  "connection",
  "host",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

/**
 * Reads `FITME_BACKEND_PROXY` into a map of name to origin.
 *
 * @param {string | undefined} value The variable's value.
 * @returns {Map<string, URL>} Each backend's origin, by name; empty when unset.
 */
export const parseBackendTargets = (value) => {
  /** @type {Map<string, URL>} */
  const targets = new Map();

  for (const entry of (value ?? "").split(",")) {
    const trimmed = entry.trim();

    if (trimmed === "") {
      continue;
    }

    const separator = trimmed.indexOf("=");
    const name = trimmed.slice(0, separator);

    if (separator < 1 || !NAME.test(name)) {
      throw new Error(
        `FITME_BACKEND_PROXY: "${trimmed}" isn't <name>=<origin>`
      );
    }

    const origin = new URL(trimmed.slice(separator + 1));

    if (origin.protocol !== "http:" && origin.protocol !== "https:") {
      throw new Error(`FITME_BACKEND_PROXY: ${name}'s origin isn't http(s)`);
    }

    targets.set(name, origin);
  }

  return targets;
};

/**
 * @param {import("node:http").IncomingHttpHeaders} headers The request's headers.
 * @returns {import("node:http").OutgoingHttpHeaders} Those to send on.
 */
const forwardedHeaders = (headers) => {
  /** @type {import("node:http").OutgoingHttpHeaders} */
  const kept = {};

  for (const [key, value] of Object.entries(headers)) {
    if (!DROPPED_HEADERS.has(key) && value !== undefined) {
      kept[key] = value;
    }
  }

  return kept;
};

/**
 * @param {import("node:http").ServerResponse} res The response to answer on.
 * @param {number} status The status.
 * @param {string} message What went wrong.
 */
const answerError = (res, status, message) => {
  if (res.headersSent) {
    res.destroy();

    return;
  }

  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: { code: "backend_proxy", message } }));
};

/**
 * Sends the backend's answer on to the app as it arrives. A backend that drops
 * mid-answer (Arnold restarting) cuts the app's answer short too, rather than
 * leaving it waiting for the rest.
 *
 * @param {import("node:http").IncomingMessage} answer The backend's answer.
 * @param {import("node:http").ServerResponse} res The app's response.
 * @returns {Promise<void>} Settles once the answer has ended either way.
 */
const relay = async (answer, res) => {
  res.writeHead(answer.statusCode ?? 502, forwardedHeaders(answer.headers));
  // Sent at once, so a streamed answer's first bytes aren't held back.
  res.flushHeaders();

  try {
    await pipeline(answer, res);
  } catch {
    res.destroy();
  }
};

/**
 * The middleware for these backends: a request under `/__backend/<name>/` goes
 * to that backend, with the prefix taken off; anything else goes to `next`.
 *
 * @param {Map<string, URL>} targets Each backend's origin, by name.
 * @returns {Middleware} The middleware.
 */
export const createBackendProxy = (targets) => (req, res, next) => {
  const url = req.url ?? "";

  if (!url.startsWith(BACKEND_PROXY_PREFIX)) {
    next();

    return;
  }

  const rest = url.slice(BACKEND_PROXY_PREFIX.length);
  const slash = rest.search(/[/?]/u);
  const name = slash === -1 ? rest : rest.slice(0, slash);
  const target = targets.get(name);

  if (!target) {
    answerError(res, 404, `No backend named "${name}"`);

    return;
  }

  const path = slash === -1 ? "/" : rest.slice(slash);

  const outgoing = (target.protocol === "https:" ? https : http).request(
    {
      headers: forwardedHeaders(req.headers),
      hostname: target.hostname.replaceAll(IPV6_BRACKETS, ""),
      method: req.method,
      path: path.startsWith("?") ? `/${path}` : path,
      port: target.port,
      protocol: target.protocol,
    },
    (answer) => {
      void relay(answer, res);
    }
  );

  outgoing.on("error", (error) => {
    answerError(
      res,
      502,
      `Backend "${name}" at ${target.origin} didn't answer: ${error.message}`
    );
  });
  // The app went away (Stop, a closed screen): stop the backend's work too.
  res.on("close", () => {
    if (!res.writableFinished) {
      outgoing.destroy();
    }
  });
  req.pipe(outgoing);
};

/**
 * Metro's config with the backend proxy in front of its own middleware, when
 * `FITME_BACKEND_PROXY` names any backend; otherwise the config as it was.
 *
 * @template {{ server?: { enhanceMiddleware?: (middleware: Middleware, server: unknown) => Middleware } }} Config The type of the config passed in.
 * @param {Config} config Metro's config.
 * @param {string | undefined} value `FITME_BACKEND_PROXY`.
 * @returns {Config} The config, with the proxy when there's a backend.
 */
export const withBackendProxy = (config, value) => {
  const targets = parseBackendTargets(value);

  if (targets.size === 0) {
    return config;
  }

  const proxy = createBackendProxy(targets);
  const enhance = config.server?.enhanceMiddleware;

  return {
    ...config,
    server: {
      ...config.server,
      /**
       * @param {Middleware} metroMiddleware Metro's own middleware.
       * @param {unknown} server Metro's server.
       * @returns {Middleware} The proxy, then Metro's.
       */
      enhanceMiddleware: (metroMiddleware, server) => {
        const inner = enhance
          ? enhance(metroMiddleware, server)
          : metroMiddleware;

        /** @type {Middleware} */
        const proxied = (req, res, next) => {
          proxy(req, res, () => {
            inner(req, res, next);
          });
        };

        return proxied;
      },
    },
  };
};
