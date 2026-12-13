/**
 * The Arnold warmup Scene on the fixture server, over HTTP as the capture
 * app reaches it: what it expects on screen in each App language (the
 * request, the reply and two single Exercise cards with their thumbnails),
 * the route sending the request, the replayed Conversation streamed on eve's
 * routes under `/arnold`, and every request that isn't the Conversation's,
 * or from a Scene picked before, recorded as unexpected.
 */
import { once } from "node:events";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";

import { startFixtureServer } from "~/capture/server/fixture-server";
import type {
  FixtureServer,
  ServeMedia,
} from "~/capture/server/fixture-server";
import type { LibrarySnapshot, SnapshotMedia } from "~/capture/server/scene";
import { captureScenes } from "~/capture/server/scenes";
import type { ArnoldWarmupContent } from "~/capture/server/scenes/arnold-warmup";
import { EXERCISE_CARD } from "~/components/chat/cards/exercise-card-result";
import { fakeExercise } from "~/test-utils/fake-exercises";

const THUMBNAIL = "/storage/v1/render/image/public/library";

const CIRCLES = "example-arm-circles";
const ROTATION = "example-band-rotation";

/** Made-up Exercises in English and Ukrainian: the repository is public. */
const EXERCISES = [
  fakeExercise(CIRCLES, {
    name: "Example Arm Circles",
    thumbnail: { extension: "jpg", oid: "1".repeat(64) },
    translations: { uk: { name: "Приклад кола руками" } },
  }),
  fakeExercise(ROTATION, {
    name: "Example Band Rotation",
    thumbnail: { extension: "jpg", oid: "2".repeat(64) },
    translations: { uk: { name: "Приклад обертання з еспандером" } },
  }),
  fakeExercise("example-english-only", { name: "Example English Only" }),
];

/** A sample of the Scene content in each App language, made up here. */
const TEXT = {
  en: {
    reply: "Loosen your shoulders first. Two rounds of these.",
    userMessage: "What's a good warmup before my upper body workout?",
  },
  uk: {
    reply: "Спершу розімни плечі. Два кола цих вправ.",
    userMessage: "Яка розминка підійде перед тренуванням верху тіла?",
  },
} as const;

const contentIn = (
  language: keyof typeof TEXT,
  slugs: readonly (readonly string[])[] = [[CIRCLES], [ROTATION]]
): ArnoldWarmupContent => ({
  athlete: {
    email: "athlete@example.com",
    first_name: "Kirill",
    last_name: "Provorov",
  },
  capturedAt: "2026-12-14T09:41:00.000Z",
  conversation: {
    ...TEXT[language],
    toolCalls: slugs.map((shown, index) => ({
      input: { exercise_slugs: [...shown] },
      output: { exercise_slugs: [...shown] },
      toolCallId: `call_warmup_${index}`,
      toolName: "show_exercises",
    })),
  },
  profile: {
    age: 32,
    gender: "male",
    height: 180,
    measurement_system: "metric",
    weight: 82,
  },
});

let dir: string;
let server: FixtureServer;
let content: ArnoldWarmupContent;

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
    manifest: { firstPages: {} },
  };
};

const serveMedia: ServeMedia = (_request, response, media) => {
  response.writeHead(200, { "Content-Type": media.contentType });
  response.end(`served ${path.basename(media.file)}`);
};

const request = async (
  pathname: string,
  init: { body?: string; method?: string } = {}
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
    headers: incoming.headers,
    status: incoming.statusCode,
  };
};

/** The client context the English build sends with every turn. */
const ENGLISH_CONTEXT = { cards: ["exercises"], language: "en" };

/** Sends the app's first message, as eve's client does, opening a session. */
const sendMessage = async (
  message: string,
  clientContext: unknown = ENGLISH_CONTEXT
) =>
  await request("/arnold/eve/v1/session", {
    body: JSON.stringify({ clientContext, message }),
    method: "POST",
  });

/** The stream's lines' event types, read to its tail. */
const eventTypes = (ndjson: string): string[] =>
  ndjson
    .split("\n")
    .filter((line) => line !== "")
    .flatMap((line) => {
      const parsed: { facts?: { type: string }[] } = JSON.parse(line);

      return parsed.facts?.map(({ type }) => type) ?? [];
    });

const unexpected = () =>
  server
    .ledger()
    .requests.filter(({ expected }) => !expected)
    .map(({ method, path: at, status }) => `${method} ${at} ${status}`);

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "arnold-warmup-"));
  content = contentIn("en");
  server = await startFixtureServer({
    inputs: { content: () => content, library: madeUpSnapshot() },
    port: 0,
    scenes: captureScenes,
    serveMedia,
  });
});

afterEach(async () => {
  await server.close();
  rmSync(dir, { force: true, recursive: true });
});

describe("the Arnold warmup Scene", () => {
  it.each([
    {
      badges: ["Equipment: Bodyweight", "Difficulty: Beginner"],
      cards: ["Example Arm Circles", "Example Band Rotation"],
      folder: "en-US",
      language: "en" as const,
    },
    {
      badges: ["Обладнання: Власна вага", "Складність: Початковий рівень"],
      cards: ["Приклад кола руками", "Приклад обертання з еспандером"],
      folder: "uk-UA",
      language: "uk" as const,
    },
  ])(
    "expects the request, the reply and two single Exercise cards with their badges in $language",
    ({ badges, cards, folder, language }) => {
      content = contentIn(language);

      const { expect: expectation, startup } = server.pickScene(
        "arnold-warmup",
        { appLanguage: language, folder }
      );

      const card = (slug: string, label: string | undefined, oid: string) => [
        {
          id: slug,
          label,
          media: `${THUMBNAIL}/${slug}/${oid.repeat(64)}.jpg`,
          testId: EXERCISE_CARD,
        },
        {
          id: `${slug}:equipment:bodyweight`,
          label: badges[0],
          media: null,
          testId: "equipment-badge",
          within: slug,
        },
        {
          id: `${slug}:difficulty`,
          label: badges[1],
          media: null,
          testId: "difficulty-badge",
          within: slug,
        },
      ];

      expect(expectation).toEqual({
        list: null,
        video: null,
        visible: [
          { id: "request", label: TEXT[language].userMessage, media: null },
          { id: "reply", label: TEXT[language].reply, media: null },
          ...card(CIRCLES, cards[0], "1"),
          ...card(ROTATION, cards[1], "2"),
        ],
      });
      expect(startup).toMatchObject({
        now: "2026-12-14T09:41:00.000Z",
        pro: "renewing",
        user: { email: "athlete@example.com", firstName: "Kirill" },
      });

      // The Arnold screen sends the request itself, as the User's message.
      const route = new URL(startup.route, "fitme://app");

      expect(route.pathname).toBe("/arnold");
      expect(route.searchParams.get("initialMessage")).toBe(
        TEXT[language].userMessage
      );
    }
  );

  it("replays the Conversation on eve's routes, streaming it as it's written", async () => {
    server.pickScene("arnold-warmup", { appLanguage: "en", folder: "en-US" });

    const created = await sendMessage(TEXT.en.userMessage);

    expect(created.status).toBe(202);

    const sessionId = String(created.headers["x-eve-session-id"]);

    // Following the stream, as the app does: it stays open between turns.
    const following = http.request(
      `${server.origin}/arnold/eve/v1/session/${sessionId}/stream?startIndex=0`
    );

    following.end();
    const [response] = await once(following, "response");
    // SAFETY: `once` answers the event's arguments; "response" has one.
    const incoming = response as http.IncomingMessage;

    expect(incoming.headers["content-type"]).toContain("application/x-ndjson");

    let read = "";

    for await (const chunk of incoming) {
      read += Buffer.from(chunk).toString("utf-8");

      if (eventTypes(read).includes("turn.settled")) {
        break;
      }
    }

    expect(eventTypes(read)).toEqual(
      expect.arrayContaining([
        "delivery.consumed",
        "call.settled",
        "content.completed",
        "turn.settled",
      ])
    );
    expect(read).toContain(TEXT.en.reply);
    expect(unexpected()).toEqual([]);
  });

  it("streams the same Conversation on every pick", async () => {
    const replayed = async () => {
      server.pickScene("arnold-warmup", { appLanguage: "en", folder: "en-US" });
      const created = await sendMessage(TEXT.en.userMessage);
      const sessionId = String(created.headers["x-eve-session-id"]);

      const stream = await request(
        `/arnold/eve/v1/session/${sessionId}/stream?follow=false`
      );

      return stream.body;
    };

    const first = await replayed();

    await expect(replayed()).resolves.toBe(first);
  });

  it("records a stale or other request as unexpected", async () => {
    server.pickScene("arnold-warmup", { appLanguage: "en", folder: "en-US" });
    const created = await sendMessage(TEXT.en.userMessage);
    const sessionId = String(created.headers["x-eve-session-id"]);

    // Another launch's: its session ended with the Scene picked before.
    server.pickScene("arnold-warmup", { appLanguage: "en", folder: "en-US" });

    const stale = await request(
      `/arnold/eve/v1/session/${sessionId}/stream?follow=false`
    );

    // Another App language's request.
    const otherLanguage = await sendMessage(TEXT.uk.userMessage, {
      cards: ["exercises"],
      language: "uk",
    });

    expect([stale.status, otherLanguage.status]).toEqual([409, 409]);
    expect(unexpected()).toEqual([
      `GET /arnold/eve/v1/session/${sessionId}/stream 409`,
      "POST /arnold/eve/v1/session 409",
    ]);
  });

  it("answers no eve route for a Scene replaying no Conversation", async () => {
    server.pickScene("smoke");

    const sent = await sendMessage(TEXT.en.userMessage);

    expect(sent.status).toBe(404);
    expect(unexpected()).toEqual(["POST /arnold/eve/v1/session 404"]);
  });

  it.each([
    {
      case: "a result naming two Exercises (a list card)",
      message: "needs one Exercise per show_exercises result",
      slugs: [[CIRCLES, ROTATION]],
    },
    {
      case: "the same Exercise twice",
      message: "needs distinct Exercises to show",
      slugs: [[CIRCLES], [CIRCLES]],
    },
    {
      case: "an Exercise without a name in the App language",
      message: "has no uk name for example-english-only",
      slugs: [[CIRCLES], ["example-english-only"]],
    },
  ])("refuses to start on $case", ({ message, slugs }) => {
    content = { ...contentIn("uk", slugs) };

    expect(() =>
      server.pickScene("arnold-warmup", { appLanguage: "uk", folder: "uk-UA" })
    ).toThrow(message);
  });

  it("refuses to start without a complete Conversation", () => {
    content = {
      ...contentIn("en"),
      conversation: { ...contentIn("en").conversation, reply: "" },
    };

    expect(() =>
      server.pickScene("arnold-warmup", { appLanguage: "en", folder: "en-US" })
    ).toThrow('the Scene "arnold-warmup" has no complete Conversation in en');
  });
});
