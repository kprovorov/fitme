/**
 * Arnold's session stream, paced for the app (FIT-1440).
 *
 * eve stores each little piece of what Arnold is writing as a line of its own,
 * some 35 a second, and the screen is drawn again for each one. Once drawing
 * takes as long as the next piece takes to come, the lines already read keep
 * JavaScript busy with no pause between them, and no tap, timer or navigation
 * gets a turn until Arnold slows down. So pieces are handed to eve with a gap
 * between deliveries, whatever a delivery costs to draw, and the ones of one
 * text that queued up meanwhile go as one. Anything else (his answer is done,
 * a tool started) goes at once, with the pieces before it.
 *
 * eve's cursor counts stored lines, so a joined line comes after one of the
 * protocol's own `position` records, putting it where its last piece was: a
 * reopened or reconnected stream reads on from the right place.
 */

import { z } from "zod";

type Fetch = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response>;

/** The pause before more pieces, so at most ten redraws a second for them. */
const DELIVERY_GAP_MS = 100;

/** The session stream's route: `/eve/v1/session/<id>/stream`. */
const STREAM_ROUTE = /\/eve\/v1\/session\/[^/]+\/stream$/u;

/**
 * A piece of what Arnold is writing (`content.delta`: a text, `call.input`: a
 * tool's input), with whatever else its line holds.
 */
const pieceSchema = z.looseObject({
  progress: z.looseObject({ data: z.looseObject({ delta: z.string() }) }),
});

type Piece = z.infer<typeof pieceSchema>;

/** A record of the stream's own, such as a heartbeat: never a stored line. */
const transportSchema = z.object({
  $eve: z.string(),
  next: z.number().optional(),
});

interface Line {
  /** `null` for a line that isn't a piece. */
  piece: Piece | null;
  text: string;
  transport: z.infer<typeof transportSchema> | null;
}

const parseLine = (text: string): Line => {
  try {
    const value: unknown = JSON.parse(text);

    return {
      piece: pieceSchema.safeParse(value).data ?? null,
      text,
      transport: transportSchema.safeParse(value).data ?? null,
    };
  } catch {
    // eve's reader takes a line it can't read for a stored one too.
    return { piece: null, text, transport: null };
  }
};

const withDelta = ({ progress, ...line }: Piece, delta: string) =>
  JSON.stringify({
    ...line,
    progress: { ...progress, data: { ...progress.data, delta } },
  });

/** A line to deliver, standing for one stored line or more. */
interface Delivered {
  count: number;
  delta: string;
  /** All of a piece but its delta: only pieces alike in it are one text. */
  key: string | null;
  line: Line;
  /** Where it is in the stream, or the last of its pieces. */
  position: number | null;
}

/**
 * Joins neighbouring pieces of the same text, given the position of the first
 * line it's handed. `null` is a stream read from a place counted from its end:
 * nothing is joined there until a `position` record says where it is.
 */
const createJoiner = (startIndex: number | null) => {
  let next = startIndex;

  return (lines: readonly Line[]) => {
    const delivered: Delivered[] = [];

    for (const line of lines) {
      const { piece, transport } = line;
      const position = next;
      const key = piece && position !== null ? withDelta(piece, "") : null;
      const delta = piece?.progress.data.delta ?? "";
      const last = delivered.at(-1);

      if (last && key !== null && last.key === key) {
        last.count += 1;
        last.delta += delta;
        last.position = position;
      } else {
        delivered.push({ count: 1, delta, key, line, position });
      }

      // As eve's reader counts.
      if (!transport) {
        next = next === null ? null : next + 1;
      } else if (transport.$eve === "position") {
        next = Math.max(next ?? 0, transport.next ?? 0);
      }
    }

    return delivered.flatMap(({ count, delta, line, position }) =>
      line.piece && count > 1
        ? [
            JSON.stringify({ $eve: "position", next: position }),
            withDelta(line.piece, delta),
          ]
        : [line.text]
    );
  };
};

const paceBody = (
  source: ReadableStream<Uint8Array>,
  startIndex: number | null,
  gapMs: number
) => {
  const reader = source.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const join = createJoiner(startIndex);
  /** What has arrived since the last delivery. */
  let lines: Line[] = [];
  /** How the source ended, once it has. */
  let end: "closed" | { error: unknown } | null = null;
  /** Settles once there's a line to deliver, or the source has ended. */
  let arrived = Promise.withResolvers<null>();
  /** Settles once one of them isn't a piece, or the source has ended. */
  let urgent = Promise.withResolvers<null>();
  let gap: ReturnType<typeof setTimeout> | undefined;
  let hasDelivered = false;

  const receive = async () => {
    let cut = "";

    try {
      for (;;) {
        // oxlint-disable-next-line no-await-in-loop -- a chunk at a time, in order
        const { done, value } = await reader.read();

        const parts = `${cut}${decoder.decode(value, { stream: !done })}`.split(
          "\n"
        );

        cut = done ? "" : (parts.pop() ?? "");

        for (const text of parts) {
          if (text.trim() !== "") {
            const line = parseLine(text);
            lines.push(line);
            arrived.resolve(null);

            if (line.piece === null) {
              urgent.resolve(null);
            }
          }
        }

        if (done) {
          end = "closed";
          break;
        }
      }
    } catch (error) {
      end = { error };
    }

    arrived.resolve(null);
    urgent.resolve(null);
  };

  return new ReadableStream<Uint8Array>(
    {
      cancel: (reason) => {
        clearTimeout(gap);

        return reader.cancel(reason);
      },
      // eve asks for more only once it has gone through the last delivery, so
      // the gap starts then, however long the delivery took to draw.
      pull: async (controller) => {
        if (hasDelivered) {
          const { promise, resolve } = Promise.withResolvers<null>();
          gap = setTimeout(resolve, gapMs, null);
          await Promise.race([promise, urgent.promise]);
          clearTimeout(gap);
        }

        await arrived.promise;

        if (lines.length > 0) {
          controller.enqueue(encoder.encode(`${join(lines).join("\n")}\n`));
          lines = [];
          hasDelivered = true;

          if (end === null) {
            arrived = Promise.withResolvers<null>();
            urgent = Promise.withResolvers<null>();
          }
        } else if (end === "closed") {
          controller.close();
        } else {
          controller.error(end?.error);
        }
      },
      start: () => {
        void receive();
      },
    },
    // Nothing is read ahead: a delivery made before eve asks for it would
    // miss the pieces still to come.
    { highWaterMark: 0 }
  );
};

/** Where the request starts reading, `null` when it's counted from the end. */
const startIndexOf = (url: URL) => {
  const startIndex = Number(url.searchParams.get("startIndex"));

  return startIndex >= 0 ? startIndex : null;
};

/** `fetch` for eve's client, with the session stream paced. */
export const createPacedFetch =
  ({
    fetch,
    gapMs = DELIVERY_GAP_MS,
  }: {
    fetch: Fetch;
    gapMs?: number;
  }): Fetch =>
  async (input, init) => {
    const response = await fetch(input, init);
    const url = new URL(input instanceof Request ? input.url : input);

    if (!response.ok || !response.body || !STREAM_ROUTE.test(url.pathname)) {
      return response;
    }

    const { headers, ok, status, statusText } = response;

    // SAFETY: eve reads only these members of the answer to its stream request
    // (`openStreamBody`), and a `Response` built around the paced body would
    // pump it ahead into a stream of its own.
    return {
      body: paceBody(response.body, startIndexOf(url), gapMs),
      headers,
      ok,
      status,
      statusText,
      text: () => response.text(),
    } as Response;
  };

/** What the Arnold screen's eve client fetches with. */
export const arnoldFetch = createPacedFetch({
  fetch: (input, init) => globalThis.fetch(input, init),
});
