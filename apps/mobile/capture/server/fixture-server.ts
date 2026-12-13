/**
 * The capture build's fixture server (ADR 0031): the only backend the
 * capture app reaches, on loopback. It answers the Public API's `/v1` routes
 * over the fake Public API's in-memory rows (`test-utils/fake-public-api.ts`,
 * the same contract the screen tests run on), the minimum version read,
 * synthetic Library thumbnails and a Scene's own media, plus the capture
 * controls of `capture/contract.ts`. Everything else is answered 404 and
 * recorded as unexpected, as is any route the fake doesn't implement (its
 * 501), so the runner fails a capture whose app asked for something no
 * fixture answers, even where the app shows nothing wrong.
 */
import { once } from "node:events";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";

import { z } from "zod";

import { serveExercises } from "../../test-utils/fake-exercises";
import {
  backend,
  FAKE_PUBLIC_API_URL,
  fakePublicApi,
} from "../../test-utils/fake-public-api";
import { CAPTURE_PATHS, captureReportSchema } from "../contract";
import type { CaptureReport, CaptureStartup } from "../contract";
import { solidPng } from "./png";
import type { CaptureScene } from "./scene";

/** One request the server answered, for the runner's checks. */
export interface LedgerEntry {
  /** Whether a fixture answered it; `false` fails the capture. */
  readonly expected: boolean;
  /** The Scene's launch it came in during (0 before any Scene). */
  readonly launch: number;
  readonly method: string;
  /** The path alone: a query can carry what the User typed. */
  readonly path: string;
  readonly status: number;
}

/** Everything the runner reads back: the requests and the app's reports. */
export interface CaptureLedger {
  readonly launch: number;
  readonly reports: readonly (CaptureReport & { launch: number })[];
  readonly requests: readonly LedgerEntry[];
}

export interface FixtureServer {
  readonly close: () => Promise<void>;
  readonly ledger: () => CaptureLedger;
  readonly origin: string;
}

/** The Library's thumbnails, on Supabase's image render endpoint. */
const THUMBNAIL_PATH = "/storage/v1/render/image/public/library/";

/** Every synthetic thumbnail: one grey square, the same on every run. */
const THUMBNAIL = solidPng(64, 64, [96, 96, 104]);

/** Minimum versions: none, so the capture build is never held back. */
const CLIENT_CONFIG = {
  data: { minimumVersion: { android: null, ios: null, web: null } },
};

const sceneRequestSchema = z.object({ scene: z.string() });

/** A request's headers as `fetch` takes them; a repeated one is joined. */
const headersSchema = z
  .record(z.string(), z.union([z.string(), z.array(z.string())]).optional())
  .transform(
    (headers) =>
      new Headers(
        Object.entries(headers).flatMap(([name, value]) =>
          value === undefined ? [] : [[name, [value].flat().join(", ")]]
        )
      )
  );

/** A JSON body read through `schema`; an empty or unreadable one is `null`. */
const parseJsonBody = <Schema extends z.ZodType>(
  schema: Schema,
  body: string
) => {
  try {
    return schema.safeParse(JSON.parse(body));
  } catch {
    return schema.safeParse(null);
  }
};

const readBody = async (request: IncomingMessage) => {
  const chunks: Uint8Array[] = [];

  for await (const part of request) {
    chunks.push(z.instanceof(Uint8Array).parse(part));
  }

  return Buffer.concat(chunks).toString("utf-8");
};

/** How a request was answered, and whether a fixture answered it. */
interface Answer {
  readonly body?: string | Uint8Array;
  readonly expected: boolean;
  readonly headers?: Record<string, string>;
  readonly status: number;
}

const json = (status: number, value: unknown, expected = true): Answer => ({
  body: JSON.stringify(value),
  expected,
  headers: { "Content-Type": "application/json" },
  status,
});

const png = (file: Uint8Array): Answer => ({
  body: file,
  expected: true,
  headers: { "Content-Type": "image/png" },
  status: 200,
});

const unexpected = (status: number): Answer => ({ expected: false, status });

/** A request as a route sees it. */
interface Incoming {
  readonly body: string;
  readonly headers: Headers;
  readonly method: string;
  readonly path: string;
  readonly search: string;
}

/** Answers a `/v1` route through the fake Public API. */
const answerPublicApi = async ({
  body,
  headers,
  method,
  path,
  search,
}: Incoming): Promise<Answer> => {
  const answer = await fakePublicApi.fetch(
    `${FAKE_PUBLIC_API_URL}${path}${search}`,
    { body: body === "" ? undefined : body, headers, method }
  );

  return {
    body: new Uint8Array(await answer.arrayBuffer()),
    // The fake's 501: a route it doesn't implement.
    expected: answer.status !== 501,
    headers: Object.fromEntries(answer.headers),
    status: answer.status,
  };
};

/** The capture build's state: the Scene picked, its media and the ledger. */
class CaptureState {
  launch = 0;
  startup: CaptureStartup | null = null;
  media: Readonly<Record<string, Uint8Array>> = {};
  readonly requests: LedgerEntry[] = [];
  readonly reports: (CaptureReport & { launch: number })[] = [];
  origin = "";

  private readonly scenes: ReadonlyMap<string, CaptureScene>;

  constructor(scenes: ReadonlyMap<string, CaptureScene>) {
    this.scenes = scenes;
  }

  /**
   * Starts a Scene over: every row, Exercise and request count of the fake
   * is reset first, so nothing of a previous Scene or launch survives.
   */
  pickScene(id: string): CaptureStartup | null {
    const scene = this.scenes.get(id);

    if (!scene) {
      return null;
    }

    fakePublicApi.reset();
    backend.reset();
    this.launch += 1;

    const { origin } = this;

    const prepared = scene.prepare({
      backend,
      origin,
      serveExercises: (exercises) => {
        serveExercises(exercises, { supabaseUrl: origin });
      },
    });

    this.media = prepared.media;
    this.startup = { ...prepared.startup, launch: this.launch, scene: id };

    return this.startup;
  }

  answer(incoming: Incoming): Answer | Promise<Answer> {
    const { body, method, path } = incoming;

    if (method === "POST" && path === CAPTURE_PATHS.scene) {
      const picked = parseJsonBody(sceneRequestSchema, body);
      const startup = picked.success ? this.pickScene(picked.data.scene) : null;

      return startup
        ? json(200, startup)
        : json(400, { error: "unknown scene" }, false);
    }

    if (method === "GET" && path === CAPTURE_PATHS.ledger) {
      return json(200, this.ledger());
    }

    if (method === "GET" && path === CAPTURE_PATHS.startup) {
      return this.startup
        ? json(200, this.startup)
        : json(409, { error: "no scene picked" }, false);
    }

    if (method === "POST" && path === CAPTURE_PATHS.report) {
      const report = parseJsonBody(captureReportSchema, body);

      if (!report.success) {
        return unexpected(400);
      }

      this.reports.push({ ...report.data, launch: this.launch });

      return { expected: true, status: 204 };
    }

    return this.answerContent(incoming);
  }

  ledger(): CaptureLedger {
    return {
      launch: this.launch,
      reports: [...this.reports],
      requests: [...this.requests],
    };
  }

  private answerContent(incoming: Incoming): Answer | Promise<Answer> {
    const { method, path } = incoming;

    if (method === "GET" && path.startsWith(CAPTURE_PATHS.media)) {
      const file = this.media[path.slice(CAPTURE_PATHS.media.length)];

      return file ? png(file) : unexpected(404);
    }

    if (method === "GET" && path.startsWith(THUMBNAIL_PATH)) {
      return png(THUMBNAIL);
    }

    if (method === "GET" && path === "/v1/client-config") {
      return json(200, CLIENT_CONFIG);
    }

    if (path.startsWith("/v1/")) {
      return answerPublicApi(incoming);
    }

    return unexpected(404);
  }

  record(
    method: string,
    path: string,
    answer: Pick<Answer, "expected" | "status">
  ) {
    // The runner picking a Scene or reading the ledger isn't the app's.
    if (
      (method === "POST" && path === CAPTURE_PATHS.scene) ||
      (method === "GET" && path === CAPTURE_PATHS.ledger)
    ) {
      return;
    }

    const { expected, status } = answer;
    this.requests.push({ expected, launch: this.launch, method, path, status });

    if (!expected) {
      console.error(`capture: unexpected ${method} ${path} (${status})`);
    }
  }
}

const respond = (response: ServerResponse, answer: Answer) => {
  response.writeHead(answer.status, answer.headers);
  response.end(answer.body ?? "");
};

const listen = async (server: Server, port: number) => {
  server.listen(port, "127.0.0.1");
  await once(server, "listening");

  const address = z.object({ port: z.number() }).parse(server.address(), {
    error: () => "The fixture server has no TCP address",
  });

  return `http://127.0.0.1:${address.port}`;
};

/**
 * Starts the server on `127.0.0.1:<port>` (`0` for any free port, as tests
 * use). Only the runner picks a Scene (`POST /capture/scene`); the app only
 * reads the startup record it left.
 */
export const startFixtureServer = async ({
  port,
  scenes,
}: {
  readonly port: number;
  readonly scenes: ReadonlyMap<string, CaptureScene>;
}): Promise<FixtureServer> => {
  const state = new CaptureState(scenes);

  const onRequest = async (
    request: IncomingMessage,
    response: ServerResponse
  ) => {
    const method = request.method ?? "GET";
    const url = new URL(request.url ?? "/", state.origin);

    try {
      const answer = await state.answer({
        body: await readBody(request),
        headers: headersSchema.parse(request.headers),
        method,
        path: url.pathname,
        search: url.search,
      });

      state.record(method, url.pathname, answer);
      respond(response, answer);
    } catch (error) {
      state.record(method, url.pathname, unexpected(500));
      console.error(`capture: ${method} ${url.pathname} failed`, error);
      respond(response, unexpected(500));
    }
  };

  const server = createServer((request, response) => {
    void onRequest(request, response);
  });

  state.origin = await listen(server, port);

  return {
    close: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
    ledger: () => state.ledger(),
    origin: state.origin,
  };
};
