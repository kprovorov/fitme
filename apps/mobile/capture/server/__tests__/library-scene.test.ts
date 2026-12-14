import { once } from "node:events";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";

import { CAPTURE_PATHS } from "~/capture/contract";
import { startFixtureServer } from "~/capture/server/fixture-server";
import type {
  FixtureServer,
  ServeMedia,
} from "~/capture/server/fixture-server";
import type { LibrarySnapshot, SnapshotMedia } from "~/capture/server/scene";
import { captureScenes } from "~/capture/server/scenes";
import { LIBRARY_REQUIRED_ROWS } from "~/capture/server/scenes/library";
import { fakeExercise } from "~/test-utils/fake-exercises";
import { FAKE_SESSION_TOKEN } from "~/test-utils/fake-identity";

const AS_USER = { Authorization: `Bearer ${FAKE_SESSION_TOKEN}` };

/** Made-up Exercises in English and Ukrainian, sorting differently in each. */
const EXERCISES = [
  fakeExercise("example-alpha", {
    name: "Example Alpha",
    thumbnail: { extension: "jpg", oid: "1".repeat(64) },
    translations: { uk: { name: "Приклад Яблуко" } },
  }),
  fakeExercise("example-beta", {
    name: "Example Beta",
    thumbnail: { extension: "jpg", oid: "2".repeat(64) },
    translations: { uk: { name: "Приклад Абрикос" } },
  }),
];

const THUMBNAIL = "/storage/v1/render/image/public/library";

let dir: string;
let server: FixtureServer;

/** A snapshot as `loadSnapshot` answers it, over files in a temp directory. */
const madeUpSnapshot = (): LibrarySnapshot => {
  const media = new Map<string, SnapshotMedia>();

  for (const { slug, thumbnail } of EXERCISES) {
    const file = path.join(dir, `${slug}.jpg`);
    writeFileSync(file, `jpeg of ${slug}`);
    media.set(`${slug}/${thumbnail.oid}.${thumbnail.extension}`, {
      contentType: "image/jpeg",
      file,
      size: statSync(file).size,
    });
  }

  return {
    bundle: { exercises: EXERCISES, version: 2 },
    lookup: (pathname) =>
      media.get(pathname.replace(`${THUMBNAIL}/`, "")) ?? null,
    manifest: {
      firstPages: {
        en: { slugs: ["example-alpha", "example-beta"], total: 2 },
        uk: { slugs: ["example-beta", "example-alpha"], total: 2 },
      },
    },
  };
};

const CONTENT = {
  athlete: {
    email: "athlete@example.com",
    first_name: "Kirill",
    last_name: "Provorov",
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

/** Serves a snapshot file whole, as the real `serveMedia` does without a range. */
const serveMedia: ServeMedia = (_request, response, media) => {
  response.writeHead(200, { "Content-Type": media.contentType });
  response.end(`served ${path.basename(media.file)}`);
};

const request = async (
  pathname: string,
  init: {
    body?: string;
    headers?: Record<string, string>;
    method?: string;
  } = {}
) => {
  const sent = http.request(`${server.origin}${pathname}`, init);
  sent.end(init.body);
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
    type: incoming.headers["content-type"],
  };
};

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "library-scene-"));
  server = await startFixtureServer({
    inputs: { content: () => CONTENT, library: madeUpSnapshot() },
    port: 0,
    scenes: captureScenes,
    serveMedia,
  });
});

afterEach(async () => {
  await server.close();
  rmSync(dir, { force: true, recursive: true });
});

describe("the Library Scene", () => {
  it("is found by its file, beside the other Scenes", () => {
    expect([...captureScenes.keys()]).toEqual(
      expect.arrayContaining(["arnold-warmup", "library", "smoke"])
    );
  });

  it("expects the App language's first page, in its order, with its thumbnails", () => {
    const { expect: expectation, startup } = server.pickScene("library", {
      appLanguage: "uk",
      folder: "uk-UA",
    });

    expect(expectation).toEqual({
      list: {
        items: [
          {
            id: "example-beta",
            label: "Приклад Абрикос",
            media: [`${THUMBNAIL}/example-beta/${"2".repeat(64)}.jpg`],
          },
          {
            id: "example-alpha",
            label: "Приклад Яблуко",
            media: [`${THUMBNAIL}/example-alpha/${"1".repeat(64)}.jpg`],
          },
        ],
        required: LIBRARY_REQUIRED_ROWS,
      },
      video: null,
      visible: [{ id: "title", label: "Бібліотека", media: [] }],
    });
    expect(startup).toMatchObject({
      now: "2026-12-14T09:41:00.000Z",
      pro: "renewing",
      route: "/library",
      user: { email: "athlete@example.com", firstName: "Kirill" },
    });
  });

  it("serves the snapshot's Exercises and files, and records a file it hasn't got", async () => {
    server.pickScene("library", { appLanguage: "uk", folder: "uk-UA" });

    const listed = await request("/v1/exercises?language=uk", {
      headers: AS_USER,
    });

    expect(listed.body.indexOf("Приклад Абрикос")).toBeLessThan(
      listed.body.indexOf("Приклад Яблуко")
    );

    const shown = await request(
      `${THUMBNAIL}/example-beta/${"2".repeat(64)}.jpg?width=144&height=144`
    );

    expect(shown).toEqual({
      body: "served example-beta.jpg",
      status: 200,
      type: "image/jpeg",
    });

    const missing = await request(
      `${THUMBNAIL}/example-gone/${"3".repeat(64)}.jpg`
    );

    expect(missing.status).toBe(404);
    expect(
      server
        .ledger()
        .requests.filter(({ expected }) => !expected)
        .map(({ path: at }) => at)
    ).toEqual([`${THUMBNAIL}/example-gone/${"3".repeat(64)}.jpg`]);
  });

  it("records a file it couldn't serve as it was answered", async () => {
    const refusing = await startFixtureServer({
      inputs: { content: () => CONTENT, library: madeUpSnapshot() },
      port: 0,
      scenes: captureScenes,
      serveMedia: (_request, response) => {
        response.writeHead(416).end();
      },
    });

    try {
      refusing.pickScene("library", { appLanguage: "en", folder: "en-US" });
      const thumbnail = `${THUMBNAIL}/example-beta/${"2".repeat(64)}.jpg`;
      const sent = http.request(`${refusing.origin}${thumbnail}`);
      sent.end();
      const [response] = await once(sent, "response");
      // SAFETY: `once` answers the event's arguments; "response" has one.
      (response as http.IncomingMessage).resume();
      await once(response as http.IncomingMessage, "end");

      expect(
        refusing
          .ledger()
          .requests.map(({ expected, status }) => ({ expected, status }))
      ).toEqual([{ expected: false, status: 416 }]);
    } finally {
      await refusing.close();
    }
  });

  it("refuses to start without a capture or a first page in its language", async () => {
    const withoutCapture = await request(CAPTURE_PATHS.scene, {
      body: JSON.stringify({ scene: "library" }),
      method: "POST",
    });

    expect(withoutCapture.status).toBe(400);

    expect(() =>
      server.pickScene("library", { appLanguage: "ja", folder: "ja-JP" })
    ).toThrow("the Library snapshot has no first page in ja");
    // A Scene that couldn't start leaves none to start.
    await expect(request(CAPTURE_PATHS.startup)).resolves.toMatchObject({
      status: 409,
    });
  });

  it("refuses to start on a server without the snapshot", async () => {
    const bare = await startFixtureServer({ port: 0, scenes: captureScenes });

    try {
      expect(() =>
        bare.pickScene("library", { appLanguage: "en", folder: "en-US" })
      ).toThrow('the Scene "library" needs the Library snapshot');
    } finally {
      await bare.close();
    }
  });
});
