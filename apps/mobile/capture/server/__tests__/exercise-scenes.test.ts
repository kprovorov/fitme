import { once } from "node:events";
import http from "node:http";

import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";

import { startFixtureServer } from "~/capture/server/fixture-server";
import type {
  FixtureServer,
  ServeMedia,
} from "~/capture/server/fixture-server";
import type { LibrarySnapshot } from "~/capture/server/scene";
import { captureScenes } from "~/capture/server/scenes";
import { fakeExercise } from "~/test-utils/fake-exercises";
import type { FakeExerciseOptions } from "~/test-utils/fake-exercises";
import { FAKE_SESSION_TOKEN } from "~/test-utils/fake-identity";

const AS_USER = { Authorization: `Bearer ${FAKE_SESSION_TOKEN}` };

const SLUGS = [
  "barbell-bent-over-row",
  "cable-bar-curl",
  "kettlebell-single-arm-row",
  "machine-pulldown",
] as const;

const OBJECT = "/storage/v1/object/public/library";

const clipOf = (index: number) =>
  `${OBJECT}/${SLUGS[index]}/${String(index + 1).repeat(64)}.mp4`;

/**
 * The four Exercises, made up but for their slugs: in English and Ukrainian,
 * a barbell pull for intermediates, each with its own clip.
 */
const exercisesWith = (overrides: FakeExerciseOptions = {}) =>
  SLUGS.map((slug, index) =>
    fakeExercise(slug, {
      difficulty: "intermediate",
      equipment: ["barbell"],
      movement_patterns: ["pull"],
      name: `Example ${index}`,
      translations: {
        uk: { name: `Приклад ${index}`, short_description: `Опис ${index}` },
      },
      video: { extension: "mp4", oid: String(index + 1).repeat(64) },
      ...overrides,
    })
  );

const CONTENT = {
  athlete: {
    email: "athlete@example.com",
    first_name: "Sam",
    last_name: "Capture",
  },
  capturedAt: "2026-12-14T09:41:00.000Z",
  profile: {
    age: 32,
    gender: "male",
    height: 180,
    measurement_system: "metric",
    weight: 82,
  },
};

/** A snapshot holding every clip but those `missing` names. */
const snapshotOf = (
  exercises: ReturnType<typeof exercisesWith>,
  missing: readonly string[] = []
): LibrarySnapshot => ({
  bundle: { exercises, version: 2 },
  lookup: (pathname) =>
    pathname.startsWith(OBJECT) && !missing.includes(pathname)
      ? { contentType: "video/mp4", file: pathname, size: 4 }
      : null,
  manifest: {},
});

/** Serves a clip whole, as the real `serveMedia` does without a range. */
const serveMedia: ServeMedia = (_request, response, media) => {
  response.writeHead(200, { "Content-Type": media.contentType });
  response.end("clip");
};

let server: FixtureServer;

const start = async (
  snapshot: LibrarySnapshot,
  serve: ServeMedia = serveMedia
) => {
  server = await startFixtureServer({
    inputs: { content: () => CONTENT, library: snapshot },
    port: 0,
    scenes: captureScenes,
    serveMedia: serve,
  });
};

const get = async (pathname: string, headers: Record<string, string> = {}) => {
  const sent = http.request(`${server.origin}${pathname}`, { headers });
  sent.end();
  const [response] = await once(sent, "response");
  // SAFETY: `once` answers the event's arguments; "response" has one.
  const incoming = response as http.IncomingMessage;
  const chunks: Buffer[] = [];

  for await (const chunk of incoming) {
    chunks.push(Buffer.from(chunk));
  }

  return {
    body: Buffer.concat(chunks).toString("utf-8"),
    status: incoming.statusCode,
  };
};

beforeEach(async () => {
  await start(snapshotOf(exercisesWith()));
});

afterEach(async () => {
  await server.close();
});

describe("the Exercise detail Scenes", () => {
  it("are found by their files, one per Exercise of the run plan", () => {
    expect(
      [...captureScenes.keys()].filter((id) => id.startsWith("exercise-"))
    ).toEqual(SLUGS.map((slug) => `exercise-${slug}`));
  });

  it("open each Exercise's detail with its clip held at a frame of its own", () => {
    const frames = SLUGS.map((slug, index) => {
      const { expect: expectation, startup } = server.pickScene(
        `exercise-${slug}`,
        { appLanguage: "en", folder: "en-US" }
      );

      expect(startup.route).toBe(`/exercises/${slug}`);
      expect(expectation?.video).toEqual({
        element: "clip",
        path: clipOf(index),
        seconds: startup.media.videoSeconds,
      });

      return startup.media.videoSeconds;
    });

    expect(frames.every((seconds) => seconds !== null && seconds > 0)).toBe(
      true
    );
    // Mid-frame, so neither rounding nor a frame's edge picks its neighbour.
    expect(frames.map((seconds) => ((seconds ?? 0) * 30) % 1)).toEqual(
      SLUGS.map(() => 0.5)
    );
  });

  it("expects the clip, the name, every badge and the description in the App language", () => {
    const { expect: expectation } = server.pickScene(
      "exercise-cable-bar-curl",
      { appLanguage: "uk", folder: "uk-UA" }
    );

    expect(expectation?.list).toBeNull();
    expect(
      expectation?.visible.map(({ id, label, media }) => [id, label, media])
    ).toEqual([
      ["clip", "Відео: Приклад 1", []],
      ["name", "Приклад 1", []],
      ["equipment-barbell", "Обладнання: Штанга", []],
      ["difficulty-intermediate", "Складність: Середній рівень", []],
      ["movement-pattern-pull", "Тип руху: Тяга", []],
      ["short-description", "Опис 1", []],
      ["add-note", "Додати нотатку до вправи Приклад 1", []],
    ]);
  });

  it("signs the athlete in with no Exercise note, on Fitme Pro, at the capture's instant", async () => {
    const { startup } = server.pickScene("exercise-machine-pulldown", {
      appLanguage: "en",
      folder: "en-US",
    });

    expect(startup).toMatchObject({
      now: CONTENT.capturedAt,
      pro: "renewing",
      user: { email: CONTENT.athlete.email, firstName: "Sam" },
    });
    await expect(get("/v1/exercise-notes", AS_USER)).resolves.toEqual({
      body: JSON.stringify({ data: [] }),
      status: 200,
    });
  });

  it("serves the Exercise in the App language and its own clip from the snapshot", async () => {
    server.pickScene("exercise-machine-pulldown", {
      appLanguage: "uk",
      folder: "uk-UA",
    });

    const detail = await get(
      "/v1/exercises/machine-pulldown?language=uk",
      AS_USER
    );

    expect(detail.status).toBe(200);
    expect(JSON.parse(detail.body)).toMatchObject({
      data: {
        name: "Приклад 3",
        short_description: "Опис 3",
        video_url: `${server.origin}${clipOf(3)}`,
      },
    });
    await expect(get(clipOf(3))).resolves.toEqual({
      body: "clip",
      status: 200,
    });
    expect(server.ledger().requests.every(({ expected }) => expected)).toBe(
      true
    );
  });

  it.each(["seek", "file error", "different clip"] as const)(
    "accepts a cancelled range only for the expected clip (%s)",
    async (cause) => {
      await server.close();
      const closed = Promise.withResolvers<undefined>();
      await start(snapshotOf(exercisesWith()), (request, response) => {
        response.writeHead(206, { "Content-Type": "video/mp4" });

        if (request.headers.range === "bytes=2-") {
          response.end("ip");

          return;
        }

        response.once("close", () => closed.resolve(undefined));
        response.write("c");

        if (cause === "file error") {
          response.destroy(new Error("read failed"));
        }
      });
      server.pickScene("exercise-machine-pulldown", {
        appLanguage: "en",
        folder: "en-US",
      });

      const path = clipOf(cause === "different clip" ? 2 : 3);

      const sent = http.get(`${server.origin}${path}`, {
        headers: { Range: "bytes=0-" },
      });

      sent.on("response", (response) => response.destroy());
      // The server can close the socket before the headers arrive.
      sent.on("error", () => sent.destroy());
      await closed.promise;

      await expect(get(clipOf(3), { Range: "bytes=2-" })).resolves.toEqual({
        body: "ip",
        status: 206,
      });
      expect(server.ledger().requests).toMatchObject([
        cause === "seek"
          ? { expected: true, status: 206 }
          : { expected: false, status: 500 },
        { expected: true, status: 206 },
      ]);
    }
  );

  it("refuses to start in a language the Exercise has no text in, rather than show English", () => {
    expect(() =>
      server.pickScene("exercise-barbell-bent-over-row", {
        appLanguage: "ja",
        folder: "ja-JP",
      })
    ).toThrow("the Library snapshot has no ja text for barbell-bent-over-row");
  });

  it("refuses to start without its clip in the snapshot", async () => {
    await server.close();
    await start(snapshotOf(exercisesWith(), [clipOf(2)]));

    expect(() =>
      server.pickScene("exercise-kettlebell-single-arm-row", {
        appLanguage: "en",
        folder: "en-US",
      })
    ).toThrow("the Library snapshot has no clip for kettlebell-single-arm-row");
  });

  it("refuses to start without the Exercise in the snapshot", async () => {
    await server.close();
    await start(snapshotOf(exercisesWith().slice(1)));

    expect(() =>
      server.pickScene("exercise-barbell-bent-over-row", {
        appLanguage: "en",
        folder: "en-US",
      })
    ).toThrow("the Library snapshot has no barbell-bent-over-row");
  });
});
