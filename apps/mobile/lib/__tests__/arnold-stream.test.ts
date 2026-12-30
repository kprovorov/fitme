/**
 * Arnold's session stream as the app's fetch hands it to eve, read by eve's
 * own client: its cursor and its events are what has to come out right.
 */
import { setTimeout as setTimeoutAsync } from "node:timers/promises";

import { describe, expect, it, jest } from "@jest/globals";
import { Client } from "eve/client";
import type { SessionStreamEvent } from "eve/client";

import { createPacedFetch } from "~/lib/arnold-stream";
import { streamResponse } from "~/test-utils/fake-arnold";

const BASE_URL = "https://arnold.test";

const AT = "2026-12-30T10:00:00.000Z";

/** A piece of Arnold's answer, as eve stores it: one line of its own. */
const delta = (text: string, partId = "part_1") =>
  `${JSON.stringify({
    progress: {
      data: { delta: text, partId },
      scope: { runId: "run_1", turnId: "turn_1" },
      type: "content.delta",
    },
  })}\n`;

const completed = (text: string) =>
  `${JSON.stringify({
    at: AT,
    facts: [
      {
        data: {
          kind: "text",
          partId: "part_1",
          phase: "reply",
          runId: "run_1",
          value: text,
        },
        scope: { runId: "run_1", turnId: "turn_1" },
        type: "content.completed",
      },
    ],
  })}\n`;

/** Arnold's stream route, answering with a body the test writes to. */
const serveStream = () => {
  const encoder = new TextEncoder();

  const { promise: opened, resolve: open } =
    Promise.withResolvers<ReadableStreamDefaultController<Uint8Array>>();

  const cancelled = jest.fn<() => void>();

  const body = new ReadableStream<Uint8Array>({
    cancel: cancelled,
    start: (controller) => {
      if (controller instanceof ReadableStreamDefaultController) {
        open(controller);
      }
    },
  });

  const requested: string[] = [];

  const fetch = (input: RequestInfo | URL): Promise<Response> => {
    requested.push(new Request(input).url);

    return Promise.resolve(
      streamResponse(body, new Headers({ "x-eve-stream-version": "27" }))
    );
  };

  return {
    cancelled,
    end: async () => {
      const controller = await opened;
      controller.close();
    },
    fail: async (error: Error) => {
      const controller = await opened;
      controller.error(error);
    },
    fetch,
    requested,
    write: async (...parts: (string | Uint8Array)[]) => {
      const controller = await opened;

      controller.enqueue(
        parts[0] instanceof Uint8Array
          ? parts[0]
          : encoder.encode(parts.join(""))
      );
    },
  };
};

const attach = (
  server: ReturnType<typeof serveStream>,
  { gapMs = 5, streamIndex = 0 } = {}
) =>
  new Client({
    baseUrl: BASE_URL,
    fetch: createPacedFetch({ fetch: server.fetch, gapMs }),
  }).sessions.attach("ses_1", { streamIndex });

/** Reads until `done` says so, as the Arnold screen follows the stream. */
const readUntil = async (
  session: ReturnType<typeof attach>,
  done: (events: readonly SessionStreamEvent[]) => boolean
) => {
  const events: SessionStreamEvent[] = [];

  for await (const event of session.stream({ reconnect: false })) {
    events.push(event);

    if (done(events)) {
      break;
    }
  }

  return events;
};

const textOf = (events: readonly SessionStreamEvent[]) =>
  events
    .map((event) => (event.type === "content.delta" ? event.data.delta : ""))
    .join("");

describe("createPacedFetch", () => {
  it("gives a tap its turn while the next piece is always there already", async () => {
    const server = serveStream();
    const session = attach(server);
    await server.write(delta("0"));
    let readBeforeTap: number | undefined;
    let read = 0;
    setTimeout(() => {
      readBeforeTap = read;
    }, 0);

    for await (const _event of session.stream({ reconnect: false })) {
      read += 1;

      if (read === 50) {
        break;
      }

      await server.write(delta(String(read)));
    }

    expect(readBeforeTap).toBeLessThan(5);
  });

  it("hands over the pieces that queued up as one, and reads on after them", async () => {
    const server = serveStream();
    await server.write(delta("One "), delta("two "), delta("three"));
    await server.write(completed("One two three"));

    const session = attach(server);
    const events = await readUntil(session, (read) => read.length === 2);

    expect(events.map((event) => event.type)).toEqual([
      "content.delta",
      "content.completed",
    ]);
    expect(textOf(events)).toBe("One two three");
    // Four lines were stored, so the joined text sits at the third, its last
    // piece's, and the next read starts at the fifth.
    expect(events.map((event) => event.meta.position.line)).toEqual([2, 3]);
    expect(session.state.streamIndex).toBe(4);
  });

  it("waits before more pieces, and not once anything else arrives", async () => {
    const server = serveStream();

    const reading = readUntil(
      attach(server, { gapMs: 60_000 }),
      (events) => events.at(-1)?.type === "content.completed"
    );

    await server.write(delta("One "));
    await setTimeoutAsync(20);
    await server.write(delta("two "));
    await setTimeoutAsync(20);
    await server.write(delta("three"));
    await setTimeoutAsync(20);
    await server.write(completed("One two three"));

    const events = await reading;

    expect(
      events.map((event) =>
        event.type === "content.delta" ? event.data.delta : event.type
      )
    ).toEqual(["One ", "two three", "content.completed"]);
  });

  it("joins the pieces of a tool's input as it's written", async () => {
    const server = serveStream();

    const input = (text: string, announced = {}) =>
      `${JSON.stringify({
        progress: {
          data: { callId: "call_1", delta: text, ...announced },
          scope: { runId: "run_1", turnId: "turn_1" },
          type: "call.input",
        },
      })}\n`;

    await server.write(
      input("{", { kind: "tool", name: "propose_plan" }),
      input('"plan_id"'),
      input(":1}")
    );

    const events = await readUntil(attach(server), (read) => read.length === 2);

    expect(
      events.map((event) => event.type === "call.input" && event.data)
    ).toEqual([
      { callId: "call_1", delta: "{", kind: "tool", name: "propose_plan" },
      { callId: "call_1", delta: '"plan_id":1}' },
    ]);
  });

  it("joins only neighbouring pieces of the same text", async () => {
    const server = serveStream();
    await server.write(
      delta("a"),
      delta("b"),
      delta("x", "part_2"),
      delta("c"),
      `{"$eve":"heartbeat"}\n`,
      completed("abc")
    );

    const session = attach(server);

    const events = await readUntil(
      session,
      (read) => read.at(-1)?.type === "content.completed"
    );

    expect(
      events.map((event) =>
        event.type === "content.delta"
          ? [event.data.partId, event.data.delta]
          : event.type
      )
    ).toEqual([
      ["part_1", "ab"],
      ["part_2", "x"],
      ["part_1", "c"],
      "content.completed",
    ]);
    expect(events.map((event) => event.meta.position.line)).toEqual([
      1, 2, 3, 4,
    ]);
  });

  it("counts on from where a resumed stream starts", async () => {
    const server = serveStream();
    await server.write(
      delta("a"),
      delta("b"),
      delta("c", "part_2"),
      `{"$eve":"position","next":45}\n`,
      delta("d"),
      delta("e")
    );

    const session = attach(server, { streamIndex: 40 });
    const events = await readUntil(session, (read) => read.length === 3);

    expect(server.requested).toEqual([
      expect.stringContaining("startIndex=40"),
    ]);
    expect(events.map((event) => event.meta.position.line)).toEqual([
      41, 42, 46,
    ]);
    expect(session.state.streamIndex).toBe(47);
  });

  it("puts a letter cut across two chunks back together", async () => {
    const server = serveStream();
    const whole = new TextEncoder().encode(delta("Присідання"));
    // One byte into the text's first letter, which takes two.
    const cut = whole.findIndex((byte) => byte > 127) + 1;
    await server.write(whole.slice(0, cut));
    const reading = readUntil(attach(server), (read) => read.length === 1);
    await setTimeoutAsync(20);
    await server.write(whole.slice(cut));

    expect(textOf(await reading)).toBe("Присідання");
  });

  it("hands over what arrived before the connection broke, then its error", async () => {
    const server = serveStream();

    const answer = await createPacedFetch({ fetch: server.fetch, gapMs: 1 })(
      `${BASE_URL}/eve/v1/session/ses_1/stream`
    );

    const reader = answer.body?.getReader();
    await server.write(delta("a"));

    const first = await reader?.read();
    expect(new TextDecoder().decode(first?.value)).toBe(delta("a"));

    const lost = new Error("The network connection was lost.");
    await server.fail(lost);
    await expect(reader?.read()).rejects.toBe(lost);
  });

  it("ends when Arnold's stream ends, its last line whole", async () => {
    const server = serveStream();
    await server.write(delta("a"), delta("b").trimEnd());
    await server.end();

    const events = await readUntil(attach(server), () => false);

    expect(textOf(events)).toBe("ab");
  });

  it("closes the connection when eve stops reading", async () => {
    const server = serveStream();
    await server.write(delta("a"));
    await readUntil(attach(server), (read) => read.length === 1);

    expect(server.cancelled).toHaveBeenCalledTimes(1);
  });

  it("leaves every other answer as it came", async () => {
    const sent = Response.json({ ok: true });
    const refused = Response.json({ ok: false }, { status: 403 });

    const fetch = createPacedFetch({
      fetch: (input) =>
        Promise.resolve(
          new Request(input).url.endsWith("/stream") ? refused : sent
        ),
    });

    await expect(fetch(`${BASE_URL}/eve/v1/session/ses_1`)).resolves.toBe(sent);
    await expect(
      fetch(`${BASE_URL}/eve/v1/session/ses_1/stream`)
    ).resolves.toBe(refused);
  });
});
