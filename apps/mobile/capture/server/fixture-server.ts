/**
 * The capture build's fixture server (ADR 0031): the only backend the
 * capture app reaches, on loopback. It answers the Public API's `/v1` routes
 * over the fake Public API's in-memory rows (`test-utils/fake-public-api.ts`,
 * the same contract the screen tests run on), the minimum version read, the
 * Library's media (synthetic thumbnails, or the pinned snapshot's own files
 * for a Scene serving the real Library), a Scene's own media and its
 * replayed Arnold Conversation (eve's routes under `/arnold`, through
 * `arnold-replay.ts`), plus the capture controls of `capture/contract.ts`.
 * Everything else is answered 404 and recorded as unexpected, as is any
 * route the fake doesn't implement (its 501), so the runner fails a capture
 * whose app asked for something no fixture answers, even where the app
 * shows nothing wrong.
 */
import { once } from "node:events";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";

import { LibraryBundle as libraryBundleSchema } from "@fitme/library-bundle";
import { z } from "zod";

import { FAKE_ARNOLD_URL, fakeArnold } from "../../test-utils/fake-arnold";
import { serveExercises } from "../../test-utils/fake-exercises";
import {
  backend,
  FAKE_PUBLIC_API_URL,
  fakePublicApi,
} from "../../test-utils/fake-public-api";
import { CAPTURE_PATHS, captureReportSchema } from "../contract";
import type { CaptureReport, CaptureStartup } from "../contract";
import { replayArnoldConversation } from "./arnold-replay";
import type { ArnoldReplay } from "./arnold-replay";
import { solidPng } from "./png";
import { sceneExpectationSchema, SceneUnavailableError } from "./scene";
import type {
  CaptureInputs,
  CaptureScene,
  CaptureTarget,
  LibrarySnapshot,
  SceneExpectation,
  SnapshotMedia,
} from "./scene";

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
  /** Picks a Scene as `POST /capture/scene` does, for a runner in-process. */
  readonly pickScene: (id: string, capture?: CaptureTarget | null) => ScenePick;
}

/** The Library's thumbnails, on Supabase's image render endpoint. */
const THUMBNAIL_PATH = "/storage/v1/render/image/public/library/";

/** The Library's objects (its videos), on Supabase's storage endpoint. */
const OBJECT_PATH = "/storage/v1/object/public/library/";

/**
 * Where Arnold's eve routes are: the capture build's `EXPO_PUBLIC_ARNOLD_URL`
 * is the fixture server's origin and this path (`capture/build.sh`).
 */
const ARNOLD_PATH = "/arnold";

/** eve's session stream, NDJSON, which stays open between turns. */
const NDJSON = "application/x-ndjson";

/** Every synthetic thumbnail: one grey square, the same on every run. */
const THUMBNAIL = solidPng(64, 64, [96, 96, 104]);

/** Minimum versions: none, so the capture build is never held back. */
const CLIENT_CONFIG = {
  data: { minimumVersion: { android: null, ios: null, web: null } },
};

/**
 * The runner's pick: a Scene, and for a capture, its App language and the
 * folder naming the device's language and region.
 */
const sceneRequestSchema = z.strictObject({
  appLanguage: z.string().min(1).optional(),
  folder: z.string().min(1).optional(),
  scene: z.string(),
});

/** What the runner gets back from a pick. */
export interface ScenePick {
  readonly expect: SceneExpectation | null;
  readonly startup: CaptureStartup;
}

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
  /** A file served as it is, `Range` included (the snapshot's media). */
  readonly media?: SnapshotMedia;
  readonly status: number;
  /** A body streamed as it's written (eve's session stream). */
  readonly stream?: ReadableStream<Uint8Array>;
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

/**
 * Serves a snapshot file (`scripts/marketing-library.mjs`' `serveMedia`),
 * given by the server's starter, since that script is an ES module the app's
 * CommonJS can only load asynchronously.
 */
export type ServeMedia = (
  request: IncomingMessage,
  response: ServerResponse,
  media: SnapshotMedia
) => void;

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

/** The snapshot's exercises, served as the real Library on `origin`. */
const serveSnapshotExercises = (library: LibrarySnapshot, origin: string) => {
  const parsed = libraryBundleSchema.safeParse(library.bundle);

  if (!parsed.success) {
    throw new SceneUnavailableError(
      "the Library snapshot's bundle is malformed"
    );
  }

  serveExercises(parsed.data.exercises, { supabaseUrl: origin });
};

/** The capture build's state: the Scene picked, its media and the ledger. */
class CaptureState {
  launch = 0;
  startup: CaptureStartup | null = null;
  expectation: SceneExpectation | null = null;
  media: Readonly<Record<string, Uint8Array>> = {};
  /** The snapshot the Scene serves its Library from; synthetic when `null`. */
  library: LibrarySnapshot | null = null;
  /** The Arnold Conversation the Scene replays; none answers no eve route. */
  replay: ArnoldReplay | null = null;
  readonly requests: LedgerEntry[] = [];
  readonly reports: (CaptureReport & { launch: number })[] = [];
  origin = "";

  private readonly inputs: CaptureInputs;
  private readonly scenes: ReadonlyMap<string, CaptureScene>;

  constructor(
    scenes: ReadonlyMap<string, CaptureScene>,
    inputs: CaptureInputs
  ) {
    this.scenes = scenes;
    this.inputs = inputs;
  }

  /**
   * Starts a Scene over: every row, Exercise and request count of the fake
   * is reset first, so nothing of a previous Scene or launch survives. A
   * Scene that can't start (its inputs missing) throws
   * `SceneUnavailableError`, leaving no Scene picked.
   */
  pickScene(id: string, capture: CaptureTarget | null = null): ScenePick {
    const scene = this.scenes.get(id);

    if (!scene) {
      throw new SceneUnavailableError(`no Scene "${id}"`);
    }

    fakePublicApi.reset();
    backend.reset();
    // Every session and stream of the previous Scene ends here, so a request
    // still on its way to one is answered as for a session that's gone.
    fakeArnold.reset();
    this.startup = null;
    this.expectation = null;
    this.library = null;
    this.replay = null;
    this.media = {};
    this.launch += 1;

    const { inputs, origin } = this;

    const prepared = scene.prepare({
      backend,
      capture,
      content: () => {
        if (!inputs.content || capture === null) {
          throw new SceneUnavailableError(
            `the Scene "${id}" needs its content and a capture`
          );
        }

        return inputs.content(capture);
      },
      library: () => {
        if (!inputs.library) {
          throw new SceneUnavailableError(
            `the Scene "${id}" needs the Library snapshot`
          );
        }

        return inputs.library;
      },
      origin,
      serveExercises: (exercises) => {
        serveExercises(exercises, { supabaseUrl: origin });
      },
      serveConversation: (conversation) => {
        if (capture === null) {
          throw new SceneUnavailableError(
            `the Scene "${id}" replays a Conversation, which needs a capture`
          );
        }

        this.replay = replayArnoldConversation(conversation, {
          language: capture.appLanguage,
        });
      },
      serveLibrary: (library) => {
        serveSnapshotExercises(library, origin);
        this.library = library;
      },
    });

    this.media = prepared.media;
    // Checked as it's set: a video named for no visible element fails here.
    this.expectation = prepared.expect
      ? sceneExpectationSchema.parse(prepared.expect)
      : null;
    this.startup = { ...prepared.startup, launch: this.launch, scene: id };

    return { expect: this.expectation, startup: this.startup };
  }

  answer(incoming: Incoming): Answer | Promise<Answer> {
    const { body, method, path } = incoming;

    if (method === "POST" && path === CAPTURE_PATHS.scene) {
      return this.answerPick(body);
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

  private answerPick(body: string): Answer {
    const picked = parseJsonBody(sceneRequestSchema, body);

    if (!picked.success) {
      return json(400, { error: "malformed pick" }, false);
    }

    const { appLanguage, folder, scene } = picked.data;

    const capture =
      appLanguage !== undefined && folder !== undefined
        ? { appLanguage, folder }
        : null;

    try {
      return json(200, this.pickScene(scene, capture));
    } catch (error) {
      if (error instanceof SceneUnavailableError) {
        return json(400, { error: error.message }, false);
      }

      throw error;
    }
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

    if (
      (method === "GET" || method === "HEAD") &&
      (path.startsWith(THUMBNAIL_PATH) || path.startsWith(OBJECT_PATH))
    ) {
      return this.answerLibraryMedia(path);
    }

    if (path === ARNOLD_PATH || path.startsWith(`${ARNOLD_PATH}/`)) {
      return this.answerArnold(incoming);
    }

    if (method === "GET" && path === "/v1/client-config") {
      return json(200, CLIENT_CONFIG);
    }

    if (path.startsWith("/v1/")) {
      return answerPublicApi(incoming);
    }

    return unexpected(404);
  }

  /**
   * eve's routes, through the Scene's replayed Conversation: a refusal or any
   * other error is unexpected, and so is every route with none replayed.
   * The session stream is streamed as the fake writes it.
   */
  private async answerArnold({
    body,
    headers,
    method,
    path,
    search,
  }: Incoming): Promise<Answer> {
    if (this.replay === null) {
      return unexpected(404);
    }

    const { replay } = this;
    const refused = replay.refusals().length;

    const answer = await replay.fetch(
      `${FAKE_ARNOLD_URL}${path.slice(ARNOLD_PATH.length)}${search}`,
      { body: body === "" ? undefined : body, headers, method }
    );

    // Why, in the replay's own words: languages and card ids, never text.
    for (const refusal of replay.refusals().slice(refused)) {
      console.error(`capture: the Arnold replay refused ${refusal}`);
    }

    const answered = {
      expected: answer.status < 400,
      headers: Object.fromEntries(answer.headers),
      status: answer.status,
    };

    if (answer.body && answer.headers.get("content-type")?.startsWith(NDJSON)) {
      return { ...answered, stream: answer.body };
    }

    return { ...answered, body: new Uint8Array(await answer.arrayBuffer()) };
  }

  /**
   * A Library file: the snapshot's own for a Scene serving it, a miss being
   * unexpected (missing media fails the capture), or else the synthetic
   * thumbnail every made-up Exercise shows.
   */
  private answerLibraryMedia(path: string): Answer {
    if (this.library === null) {
      return path.startsWith(THUMBNAIL_PATH) ? png(THUMBNAIL) : unexpected(404);
    }

    const media = this.library.lookup(path);

    return media ? { expected: true, media, status: 200 } : unexpected(404);
  }

  record(
    method: string,
    path: string,
    answer: Pick<Answer, "expected" | "status">,
    launch: number = this.launch
  ) {
    // The runner picking a Scene or reading the ledger isn't the app's.
    if (
      (method === "POST" && path === CAPTURE_PATHS.scene) ||
      (method === "GET" && path === CAPTURE_PATHS.ledger)
    ) {
      return;
    }

    const { expected, status } = answer;
    this.requests.push({ expected, launch, method, path, status });

    if (!expected) {
      console.error(`capture: unexpected ${method} ${path} (${status})`);
    }
  }
}

const respond = (response: ServerResponse, answer: Answer) => {
  response.writeHead(answer.status, answer.headers);
  response.end(answer.body ?? "");
};

/**
 * Streams `stream` to the app line by line as it's written, until it ends
 * or the app drops the request, which cancels it.
 */
const respondStreaming = async (
  response: ServerResponse,
  { headers, status, stream }: Answer & { stream: ReadableStream<Uint8Array> }
) => {
  const dropped = new AbortController();

  response.on("close", () => {
    dropped.abort();
  });
  response.writeHead(status, headers);
  response.flushHeaders();

  try {
    await stream.pipeTo(
      new WritableStream({
        write: (chunk) => {
          response.write(chunk);
        },
      }),
      { signal: dropped.signal }
    );
  } catch {
    // The app dropped the stream between two lines.
  }

  response.end();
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
  inputs = {},
  port,
  scenes,
  serveMedia,
}: {
  /** What the Scenes are made from: the Library snapshot and the content. */
  readonly inputs?: CaptureInputs;
  readonly port: number;
  readonly scenes: ReadonlyMap<string, CaptureScene>;
  /** Serves a snapshot file; required with `inputs.library`. */
  readonly serveMedia?: ServeMedia;
}): Promise<FixtureServer> => {
  const state = new CaptureState(scenes, inputs);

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

      if (answer.media && serveMedia) {
        // AVPlayer can abandon a valid range when seeking to the held
        // frame. Keep the 206 for that client close. A read error destroys
        // the response with its error, and still fails the capture.
        const { launch } = state;

        const clipRange =
          method === "GET" &&
          request.headers.range !== undefined &&
          state.expectation?.video?.path === url.pathname;

        response.on("close", () => {
          const cancelledRange =
            clipRange &&
            response.statusCode === 206 &&
            response.headersSent &&
            response.errored === null;

          const status =
            response.writableFinished || cancelledRange
              ? response.statusCode
              : 500;

          state.record(
            method,
            url.pathname,
            { expected: status < 400, status },
            launch
          );
        });
        serveMedia(request, response, answer.media);
      } else if (answer.media) {
        state.record(method, url.pathname, unexpected(501));
        respond(response, unexpected(501));
      } else if (answer.stream) {
        // Recorded as it opens: it stays open for as long as the app reads.
        state.record(method, url.pathname, answer);
        await respondStreaming(response, { ...answer, stream: answer.stream });
      } else {
        state.record(method, url.pathname, answer);
        respond(response, answer);
      }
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
    pickScene: (id, capture = null) => state.pickScene(id, capture),
  };
};
