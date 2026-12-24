import { once } from "node:events";
import http from "node:http";

import { afterEach, describe, expect, it } from "@jest/globals";

import { startFixtureServer } from "~/capture/server/fixture-server";
import type {
  FixtureServer,
  ServeMedia,
} from "~/capture/server/fixture-server";
import type { LibrarySnapshot } from "~/capture/server/scene";
import { captureScenes } from "~/capture/server/scenes";
import {
  BENCH_PRESS_FRAME,
  LOGGED_BY_FLOW,
} from "~/capture/server/scenes/bench-press";
import type { BenchPressContent } from "~/capture/server/scenes/bench-press";
import {
  BENCH_CLIP,
  BENCH_ENTRY_ID,
  BENCH_SLUG,
  benchPressContent,
  benchPressExercises,
  benchPressSnapshot,
  OPEN_SESSION_ID,
} from "~/test-utils/bench-press-content";
import { FAKE_SESSION_TOKEN } from "~/test-utils/fake-identity";

const AS_USER = { Authorization: `Bearer ${FAKE_SESSION_TOKEN}` };

/** A made-up Exercise's thumbnail on the Library's render endpoint. */
const thumbnailOf = (slug: string) =>
  `/storage/v1/render/image/public/library/${slug}/${"a".repeat(64)}.webp`;

/** Serves a clip whole, as the real `serveMedia` does without a range. */
const serveMedia: ServeMedia = (_request, response, media) => {
  response.writeHead(200, { "Content-Type": media.contentType });
  response.end("clip");
};

let server: FixtureServer | undefined;

const start = async ({
  content = benchPressContent(),
  snapshot = benchPressSnapshot(),
}: {
  content?: BenchPressContent;
  snapshot?: LibrarySnapshot;
} = {}) => {
  server = await startFixtureServer({
    inputs: { content: () => content, library: snapshot },
    port: 0,
    scenes: captureScenes,
    serveMedia,
  });

  return server;
};

const pick = (fixture: FixtureServer, appLanguage = "en") =>
  fixture.pickScene("bench-press", { appLanguage, folder: "en-US" });

const request = async (
  fixture: FixtureServer,
  method: string,
  pathname: string,
  body?: unknown
) => {
  const sent = http.request(`${fixture.origin}${pathname}`, {
    headers: { ...AS_USER, "Content-Type": "application/json" },
    method,
  });

  sent.end(body === undefined ? undefined : JSON.stringify(body));
  const [response] = await once(sent, "response");
  // SAFETY: `once` answers the event's arguments; "response" has one.
  const incoming = response as http.IncomingMessage;
  const chunks: Buffer[] = [];

  for await (const chunk of incoming) {
    chunks.push(Buffer.from(chunk));
  }

  return {
    body: JSON.parse(Buffer.concat(chunks).toString("utf-8")) as unknown,
    status: incoming.statusCode,
  };
};

afterEach(async () => {
  await server?.close();
  server = undefined;
});

/** The open session's bench press, as `GET /v1/workout-sessions/{id}` reads it. */
const benchEntry = async (fixture: FixtureServer) => {
  const { body } = await request(
    fixture,
    "GET",
    `/v1/workout-sessions/${OPEN_SESSION_ID}`
  );

  // SAFETY: the fake Public API's answer for a seeded session.
  const { data } = body as {
    data: {
      exercises: {
        id: string;
        previous_sets: unknown[];
        sets: { reps_completed: number | null; weight_recommended: number }[];
      }[];
    };
  };

  return data.exercises.find(({ id }) => id === BENCH_ENTRY_ID);
};

describe("the bench press Scene", () => {
  it("opens the open session's bench press, its first set logged", async () => {
    const fixture = await start();
    const { expect: expectation, startup } = pick(fixture);

    expect(startup.route).toBe(
      `/plans/plan-upper-lower/routines/routine-upper-a/workouts/${OPEN_SESSION_ID}/exercises/${BENCH_ENTRY_ID}`
    );
    expect(startup.now).toBe("2026-12-14T09:41:00.000Z");
    expect(startup.media.videoSeconds).toBe(BENCH_PRESS_FRAME);
    expect(expectation?.video).toEqual({
      element: "clip",
      path: BENCH_CLIP,
      seconds: BENCH_PRESS_FRAME,
    });

    // The rows the app reads back: four targets of 82.5 × 8, the first
    // logged, and last session's sets as the Previous ones, worked out by
    // the fake Public API from the rows as the real one does.
    const entry = await benchEntry(fixture);
    const content = benchPressContent();

    const open = content.workoutSessions.find(
      ({ id }) => id === OPEN_SESSION_ID
    );

    expect(entry?.previous_sets).toEqual(open?.exercises[0]?.previous_sets);
    expect(entry?.sets.map((set) => set.reps_completed)).toEqual([
      8,
      null,
      null,
      null,
    ]);
    expect(entry?.sets.map((set) => set.weight_recommended)).toEqual([
      82.5, 82.5, 82.5, 82.5,
    ]);
  });

  it("holds the clock once the flow's set is logged, at the rest's time left", async () => {
    const fixture = await start();
    const { startup } = pick(fixture);
    const entry = await benchEntry(fixture);
    const loggedSetId = `${BENCH_ENTRY_ID}-s${LOGGED_BY_FLOW}`;

    expect(startup.clockHold).toEqual({
      advanceSeconds: 36,
      after: {
        method: "PATCH",
        path: `/v1/workout-session-sets/${loggedSetId}`,
      },
    });
    expect(entry).toBeDefined();

    // The write the hold waits for is the one logging the set.
    const logged = await request(
      fixture,
      "PATCH",
      startup.clockHold?.after.path ?? "",
      { reps_completed: 8, weight_completed: 82.5 }
    );

    expect(logged.status).toBe(200);

    const after = await benchEntry(fixture);
    expect(after?.sets.map((set) => set.reps_completed)).toEqual([
      8,
      8,
      null,
      null,
    ]);
  });

  it("expects the Exercise tabs, each row's Previous set and state, the clip and the rest's time left", async () => {
    const fixture = await start();
    const { expect: expectation } = pick(fixture);

    expect(expectation?.visible).toEqual([
      // One tab per Exercise of the open session, its thumbnail displayed:
      // the bench press's with the flow's set logged, the row's untouched.
      {
        id: "tab-1",
        label: "Example Bench, sets logged: 2 of 4",
        media: [thumbnailOf(BENCH_SLUG)],
      },
      {
        id: "tab-2",
        label: "Example Row, sets logged: 0 of 3",
        media: [thumbnailOf("example-row")],
      },
      { id: "clip", media: [], testId: "exercise-video" },
      { id: "muscle-group-chest", label: "Chest", media: [], over: "clip" },
      {
        id: "muscle-group-triceps",
        label: "Triceps",
        media: [],
        over: "clip",
      },
      ...[
        { reps: 8, state: "logged" },
        { reps: 8, state: "logged-by-flow" },
        { reps: 7, state: "current" },
        { reps: 6, state: "locked" },
      ].flatMap(({ reps, state }, index) => {
        const number = index + 1;
        const row = `row-${number}`;

        return [
          { id: row, media: [], testId: `set-row-${number}` },
          {
            id: `previous-${number}`,
            label: `Previous: ${reps} reps at 80 kg`,
            media: [],
            within: row,
          },
          {
            logged: {
              id: `logged-${number}`,
              label: `Set ${number}, logged`,
              media: [],
              testId: `set-number-${number}`,
              within: row,
            },
            "logged-by-flow": {
              id: `logged-${number}`,
              label: `Set ${number}, logged`,
              media: [],
              testId: `set-number-${number}`,
              within: row,
            },
            current: {
              id: `current-${number}`,
              label: `Log set ${number}`,
              media: [],
              testId: `log-set-button-${number}`,
              within: row,
            },
            locked: {
              id: `locked-${number}`,
              label: `Set ${number} reps`,
              media: [],
              testId: `set-reps-input-${number}`,
              within: row,
            },
          }[state],
        ];
      }),
      {
        id: "rest",
        label: "Rest, 1:24 left",
        media: [],
      },
    ]);

    // A Log button on a logged or locked set, or a ✓ on a locked one, would
    // be another state.
    expect(
      expectation?.absent?.map(({ label, testId }) => [testId, label])
    ).toEqual([
      ["log-set-button-1", "Log set 1"],
      ["log-set-button-2", "Log set 2"],
      ["log-set-button-4", "Log set 4"],
      ["set-number-4", "Set 4, logged"],
    ]);
  });

  it("words what it expects in the App language", async () => {
    const fixture = await start();
    const { expect: expectation } = pick(fixture, "uk");
    const labels = expectation?.visible.map(({ label }) => label);

    expect(labels).toContain("Приклад жиму, записано підходів: 2 з 4");
    expect(labels).toContain("Попередній: 7 повторень по 80 кг");
    expect(labels).toContain("Підхід 1 записано");
    expect(labels).toContain("Записати підхід 3");
    expect(labels).not.toContain("Previous: 7 reps at 80 kg");
  });

  it("refuses to start without the bench press's clip or a Plan Exercise in the snapshot", async () => {
    const withoutClip = await start({
      snapshot: benchPressSnapshot(benchPressExercises(), [BENCH_CLIP]),
    });

    expect(() => pick(withoutClip)).toThrow("has no clip for");
    await withoutClip.close();

    const [bench] = benchPressExercises();

    const withoutRow = await start({
      snapshot: benchPressSnapshot(bench ? [bench] : []),
    });

    expect(() => pick(withoutRow)).toThrow("example-row");
  });

  it("refuses to start without an Exercise of the open session in the snapshot", async () => {
    // An Exercise added to the session, outside the Plan: its tab shows it.
    const content = benchPressContent();

    const open = content.workoutSessions.find(
      ({ id }) => id === OPEN_SESSION_ID
    );

    open?.exercises.push({
      exercise_slug: "example-added",
      id: "session-open-added",
      order: 3,
      previous_sets: [],
      sets: [],
    });

    const fixture = await start({ content });

    expect(() => pick(fixture)).toThrow("example-added");
  });

  it("refuses an open session with more Exercises than its tabs show across the screen", async () => {
    const content = benchPressContent();

    const open = content.workoutSessions.find(
      ({ id }) => id === OPEN_SESSION_ID
    );

    const row = open?.exercises[1];

    for (const order of [3, 4, 5, 6]) {
      if (row) {
        open?.exercises.push({
          ...row,
          id: `session-open-row-${order}`,
          order,
        });
      }
    }

    const fixture = await start({ content });

    expect(() => pick(fixture)).toThrow("needs at most 5 Exercises");
  });

  it("refuses content its flow can't play: another set to log", async () => {
    const content = benchPressContent();
    content.workoutSessionExercise.logs = [
      { number: 3, reps: 8, weight: 82.5 },
    ];
    const fixture = await start({ content });

    expect(() => pick(fixture)).toThrow(`logs set ${LOGGED_BY_FLOW}`);
  });

  it.each([
    {
      change: (content: BenchPressContent) => {
        // The flow's untouched Log button logs the set's targets, not these.
        content.workoutSessionExercise.logs = [
          { number: 2, reps: 6, weight: 85 },
        ];
      },
      name: "a set logged at other values than its targets",
    },
    {
      change: (content: BenchPressContent) => {
        content.workoutSessionExercise.starting.loggedSets = [];
      },
      name: "starting sets other than the seeded ones",
    },
    {
      change: (content: BenchPressContent) => {
        content.workoutSessionExercise.expected.currentSet = 2;
        content.workoutSessionExercise.expected.inactiveSets = [3, 4];
      },
      name: "rows the flow can't leave",
    },
    {
      change: (content: BenchPressContent) => {
        content.profile.measurement_system = "us";
      },
      name: "a session in another unit than the Profile's",
    },
  ])(
    "refuses content the app wouldn't show as it says: $name",
    async ({ change }) => {
      const content = benchPressContent();
      change(content);
      const fixture = await start({ content });

      expect(() => pick(fixture)).toThrow('the Scene "bench-press"');
    }
  );
});
