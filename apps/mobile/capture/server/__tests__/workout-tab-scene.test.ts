import { once } from "node:events";
import http from "node:http";

import { appLanguages } from "@fitme/core";
import { afterEach, beforeAll, describe, expect, it } from "@jest/globals";
import { z } from "zod";

import { startFixtureServer } from "~/capture/server/fixture-server";
import type { FixtureServer } from "~/capture/server/fixture-server";
import { captureScenes } from "~/capture/server/scenes";
import { CARD_THUMBNAILS } from "~/capture/server/scenes/workout-tab";
import { FAKE_SESSION_TOKEN } from "~/test-utils/fake-identity";
import { loadMarketingContent } from "~/test-utils/marketing-content";
import {
  planSlugsOf,
  planSnapshot,
  planThumbnail,
} from "~/test-utils/workout-tab-content";

const SCENE = "workout-tab";
const AS_USER = { Authorization: `Bearer ${FAKE_SESSION_TOKEN}` };

/** The Scene's content, every field kept, for a test to alter. */
const contentSchema = z.looseObject({
  plan: z.looseObject({
    routines: z.array(z.looseObject({ name: z.string() })),
  }),
  workoutSessions: z.array(z.looseObject({ finished_at: z.string() })),
});

let loaded: ReturnType<typeof loadMarketingContent>;
let server: FixtureServer | null = null;

const start = async (
  appLanguage: string,
  change: (content: z.infer<typeof contentSchema>) => unknown = (content) =>
    content
) => {
  const { content, folder } = loaded.of(SCENE, appLanguage);
  const slugs = planSlugsOf(content);

  server = await startFixtureServer({
    inputs: {
      content: () => change(contentSchema.parse(content)),
      library: planSnapshot(slugs),
    },
    port: 0,
    scenes: captureScenes,
  });

  const { origin, pickScene } = server;

  return {
    content: contentSchema.parse(content),
    origin,
    pick: () => pickScene(SCENE, { appLanguage, folder }),
    slugs,
  };
};

const get = async (origin: string, pathname: string): Promise<unknown> => {
  const sent = http.request(`${origin}${pathname}`, { headers: AS_USER });
  sent.end();
  const [response] = await once(sent, "response");
  // SAFETY: `once` answers the event's arguments; "response" has one.
  const incoming = response as http.IncomingMessage;
  const chunks: Buffer[] = [];

  for await (const chunk of incoming) {
    chunks.push(Buffer.from(chunk));
  }

  return JSON.parse(Buffer.concat(chunks).toString("utf-8"));
};

beforeAll(() => {
  loaded = loadMarketingContent([SCENE]);
});

afterEach(async () => {
  await server?.close();
  server = null;
});

describe("the Workout tab Scene", () => {
  it("opens the app where it opens, on its own day, and expects the trained week and the Next Routine", async () => {
    const { pick, slugs } = await start("en");
    const { expect: expectation, startup } = pick();

    expect(startup).toMatchObject({
      clockHold: null,
      now: "2026-12-19T09:41:00.000Z",
      pro: "renewing",
      route: "/",
    });

    const labels = Object.fromEntries(
      expectation?.visible.map(({ id, label }) => [id, label]) ?? []
    );

    expect(labels).toMatchObject({
      routines: "Routines",
      start: "Start Upper A — Chest & Back",
      "this-week": "This Week",
      week: "December 2026. Trained on Monday, Tuesday, Thursday, Friday. Weekly streak: 4 weeks",
      "routine-position": "Routine 1 of 4",
    });
    expect(labels["next-routine"]).toMatch(
      /^Upper A — Chest & Back, 5 exercises, 60 minutes, Muscle groups: /u
    );
    expect(labels["muscles-trained"]).toMatch(
      /^Muscles Trained, 16 muscle groups, .+ and 13 more muscle groups$/u
    );
    // The card draws four of its five Exercises' thumbnails.
    expect(
      expectation?.visible.find(({ id }) => id === "next-routine")?.media
    ).toEqual(slugs.slice(0, CARD_THUMBNAILS).map(planThumbnail));
  });

  it.each(appLanguages)(
    "starts in %s, with its Routine's name and its own words",
    async (appLanguage) => {
      const { content, pick } = await start(appLanguage);
      const { expect: expectation } = pick();
      const name = content.plan.routines[0]?.name ?? "";
      const [week, , card] = expectation?.visible ?? [];

      expect(card?.label?.startsWith(`${name}, `)).toBe(true);
      expect(week?.label).toMatch(/2026/u);
      // Read as English only in English: every text is the language's own.
      expect(week?.label?.startsWith("December 2026. Trained on")).toBe(
        appLanguage === "en"
      );
    }
  );

  it("serves the active Plan, every finished session, the streak and no open session", async () => {
    const { content, origin, pick } = await start("uk");
    pick();

    const [active, finished, open, goals] = await Promise.all([
      get(origin, "/v1/plans/active"),
      get(origin, "/v1/workout-sessions?status=finished&limit=50"),
      get(origin, "/v1/workout-sessions?status=in_progress&limit=1"),
      get(origin, "/v1/weekly-goals?time_zone=UTC"),
    ]);

    expect(active).toMatchObject({
      data: { routines: content.plan.routines.map(({ name }) => ({ name })) },
    });
    expect(finished).toMatchObject({ total: 8, weight_unit: "kg" });
    expect(open).toMatchObject({ data: [] });
    expect(goals).toMatchObject({ streak: 4 });
  });

  it("refuses an open session, which would show Continue, and a week with none", async () => {
    const opened = await start("en", (content) => ({
      ...content,
      workoutSessions: content.workoutSessions.map((session, index) =>
        index === 0 ? { ...session, finished_at: null } : session
      ),
    }));

    expect(opened.pick).toThrow("so it can't have an open session");
    await server?.close();

    const untrained = await start("en", (content) => ({
      ...content,
      capturedAt: "2026-12-21T09:41:00.000Z",
    }));

    expect(untrained.pick).toThrow("needs a Routine and a session this week");
  });
});
