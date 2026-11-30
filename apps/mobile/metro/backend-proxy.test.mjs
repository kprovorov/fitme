import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import { after, before, describe, it } from "node:test";

import {
  createBackendProxy,
  parseBackendTargets,
  withBackendProxy,
} from "./backend-proxy.mjs";

/**
 * Starts a server on a free port of a loopback address.
 *
 * @param {http.RequestListener} listener What it answers.
 * @param {string} host The address, 127.0.0.1 unless given.
 * @returns {Promise<{ origin: string, server: http.Server }>} Its origin.
 */
const listen = async (listener, host = "127.0.0.1") => {
  const server = http.createServer(listener);
  server.listen(0, host);
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const shown = host.includes(":") ? `[${host}]` : host;

  return { origin: `http://${shown}:${address.port}`, server };
};

/** @type {{ body: string, headers: http.IncomingHttpHeaders, method: string | undefined, url: string | undefined }[]} */
const seen = [];

/** @type {(() => void) | undefined} */
let releaseStream;

const backend = await listen((req, res) => {
  if (req.url === "/stream") {
    res.writeHead(200, { "content-type": "application/x-ndjson" });
    res.write('{"line":1}\n');
    releaseStream = () => {
      res.end('{"line":2}\n');
    };

    return;
  }

  if (req.url === "/drop") {
    res.writeHead(200, { "content-type": "application/x-ndjson" });
    res.write('{"line":1}\n', () => {
      res.destroy();
    });

    return;
  }

  let body = "";
  req.setEncoding("utf-8");
  req.on("data", (chunk) => {
    body += chunk;
  });
  req.on("end", () => {
    seen.push({ body, headers: req.headers, method: req.method, url: req.url });
    res.writeHead(201, {
      "content-type": "application/json",
      "x-backend": "yes",
    });
    res.end('{"ok":true}');
  });
});

const ipv6 = await listen((_req, res) => {
  res.writeHead(200);
  res.end("ipv6");
}, "::1");

const targets = parseBackendTargets(
  `api=${backend.origin},down=http://127.0.0.1:1,v6=${ipv6.origin}`
);

const proxy = createBackendProxy(targets);

const front = await listen((req, res) => {
  proxy(req, res, () => {
    res.writeHead(200);
    res.end("metro");
  });
});

after(() => {
  front.server.close();
  backend.server.close();
  ipv6.server.close();
});

void describe("parseBackendTargets", () => {
  void it("reads each name=origin pair", () => {
    const parsed = parseBackendTargets(
      " api=http://127.0.0.1:4000 , arnold=https://arnold.test/ "
    );

    assert.deepEqual(
      [...parsed].map(([name, url]) => [name, url.origin]),
      [
        ["api", "http://127.0.0.1:4000"],
        ["arnold", "https://arnold.test"],
      ]
    );
  });

  void it("is empty when unset or blank", () => {
    assert.equal(parseBackendTargets(undefined).size, 0);
    assert.equal(parseBackendTargets(" , ").size, 0);
  });

  void it("refuses an entry that isn't name=origin", () => {
    assert.throws(() => parseBackendTargets("http://127.0.0.1:4000"));
    assert.throws(() => parseBackendTargets("API=http://127.0.0.1:4000"));
    assert.throws(() => parseBackendTargets("api=ftp://127.0.0.1"));
    assert.throws(() => parseBackendTargets("api=not a url"));
  });
});

void describe("the proxy", () => {
  before(() => {
    seen.length = 0;
  });

  void it("forwards the method, path, query, headers and body, prefix off", async () => {
    const answer = await fetch(
      `${front.origin}/__backend/api/v1/plans?limit=1`,
      {
        body: '{"name":"Push"}',
        headers: {
          authorization: "Bearer token",
          "content-type": "application/json",
        },
        method: "POST",
      }
    );

    assert.equal(answer.status, 201);
    assert.equal(answer.headers.get("x-backend"), "yes");
    assert.deepEqual(await answer.json(), { ok: true });
    const [request] = seen;
    assert.equal(request?.method, "POST");
    assert.equal(request?.url, "/v1/plans?limit=1");
    assert.equal(request?.body, '{"name":"Push"}');
    assert.equal(request?.headers.authorization, "Bearer token");
    assert.equal(request?.headers.host, new URL(backend.origin).host);
  });

  void it("sends the backend's root for a bare name and a bare query", async () => {
    seen.length = 0;
    const bare = await fetch(`${front.origin}/__backend/api`);
    await bare.text();
    const query = await fetch(`${front.origin}/__backend/api?x=1`);
    await query.text();
    assert.deepEqual(
      seen.map((request) => request.url),
      ["/", "/?x=1"]
    );
  });

  void it("streams an answer as the backend writes it", async () => {
    const answer = await fetch(`${front.origin}/__backend/api/stream`);
    assert.ok(answer.body);
    const reader = answer.body.getReader();
    const decoder = new TextDecoder();
    const first = await reader.read();
    // The first line arrives while the backend still holds the second.
    assert.equal(decoder.decode(first.value), '{"line":1}\n');
    releaseStream?.();
    const second = await reader.read();
    assert.equal(decoder.decode(second.value), '{"line":2}\n');
    const end = await reader.read();
    assert.equal(end.done, true);
  });

  void it("cuts the answer short when the backend drops mid-answer", async () => {
    const answer = await fetch(`${front.origin}/__backend/api/drop`);
    assert.ok(answer.body);
    const reader = answer.body.getReader();
    const first = await reader.read();
    assert.equal(new TextDecoder().decode(first.value), '{"line":1}\n');
    await assert.rejects(reader.read());
  });

  void it("reaches a backend on an IPv6 loopback", async () => {
    const answer = await fetch(`${front.origin}/__backend/v6/health`);
    assert.equal(answer.status, 200);
    assert.equal(await answer.text(), "ipv6");
  });

  void it("leaves every other path to Metro", async () => {
    const answer = await fetch(`${front.origin}/status`);
    assert.equal(await answer.text(), "metro");
  });

  void it("answers 404 for a backend it doesn't know", async () => {
    const answer = await fetch(`${front.origin}/__backend/library/covers`);
    assert.equal(answer.status, 404);
    const body = await answer.json();
    assert.equal(body.error.code, "backend_proxy");
  });

  void it("answers 502 when the backend doesn't answer", async () => {
    const answer = await fetch(`${front.origin}/__backend/down/health`);
    assert.equal(answer.status, 502);
    const body = await answer.json();
    assert.equal(body.error.code, "backend_proxy");
  });
});

void describe("withBackendProxy", () => {
  void it("leaves the config alone without a backend", () => {
    const config = { server: {} };
    assert.equal(withBackendProxy(config, undefined), config);
  });

  void it("puts the proxy in front of Metro's middleware and any enhancer", () => {
    /** @type {string[]} */
    const calls = [];

    const config = withBackendProxy(
      {
        server: {
          /** @param {import("./backend-proxy.mjs").Middleware} middleware Metro's. */
          enhanceMiddleware: (middleware) => (req, res, next) => {
            calls.push("enhancer");
            middleware(req, res, next);
          },
        },
      },
      `api=${backend.origin}`
    );

    const enhance = config.server?.enhanceMiddleware;
    assert.ok(enhance);

    const middleware = enhance(() => {
      calls.push("metro");
    }, undefined);

    const req = /** @type {http.IncomingMessage} */ ({ url: "/status" });
    const res = /** @type {http.ServerResponse} */ ({});
    middleware(req, res, () => {
      calls.push("next");
    });
    assert.deepEqual(calls, ["enhancer", "metro"]);
  });
});
