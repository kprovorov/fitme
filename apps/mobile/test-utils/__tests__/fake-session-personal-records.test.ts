/**
 * The fake Public API's Personal records (ADR 0015) on the Workout Session in
 * full (`GET /v1/workout-sessions/{id}`, `POST /v1/workout-sessions` and
 * `POST /v1/workout-sessions/{id}/finish`), through the real client: the
 * records the session earned when it was finished, by Exercise slug, weights
 * as the rows hold them; none while it's open.
 */
import { beforeEach, describe, expect, it } from "@jest/globals";

import { publicApi } from "~/lib/public-api";
import { backend } from "~/test-utils/fake-public-api";
import type { SeedSession } from "~/test-utils/fake-public-api";

const DAY_1 = "2026-10-01T10:00:00.000Z";
const DAY_2 = "2026-10-02T10:00:00.000Z";

beforeEach(() => {
  backend.reset();
});

const seed = (session: SeedSession) =>
  backend.seed({ finished: true, ...session });

/** Gives each set of a seeded Exercise its logged weight, by position. */
const weigh = (exerciseId: string, weights: (number | null)[]) => {
  for (const [index, weight] of weights.entries()) {
    const set = backend.sets.find(
      ({ id }) => id === `${exerciseId}-s${index + 1}`
    );

    if (set) {
      set.weight_completed = weight;
    }
  }
};

const read = (sessionId: string) =>
  publicApi().GET("/v1/workout-sessions/{id}", {
    params: { path: { id: sessionId } },
  });

const recordsOf = async (sessionId: string) => {
  const { data } = await read(sessionId);

  return data?.data.personal_records;
};

const finish = (sessionId: string) =>
  publicApi().POST("/v1/workout-sessions/{id}/finish", {
    params: { path: { id: sessionId } },
  });

describe("the fake's Personal records on a Workout Session in full", () => {
  it("answers the records a finish awarded, then on a read and a repeated finish", async () => {
    seed({
      exercises: [
        { name: "Squat", sets: [5] },
        { name: "Bench Press", sets: [8] },
      ],
      id: "last",
      startedAt: DAY_1,
    });
    weigh("last-e1", [80]);
    weigh("last-e2", [60]);
    backend.seed({
      exercises: [
        { name: "Squat", sets: [5] },
        { name: "Bench Press", sets: [10] },
      ],
      id: "today",
      startedAt: DAY_2,
    });
    weigh("today-e1", [85]);
    weigh("today-e2", [60]);

    const awarded = [
      { exercise_slug: "bench-press", kind: "reps", reps: 10, weight: 60 },
      { exercise_slug: "squat", kind: "weight", reps: 5, weight: 85 },
    ];

    const finished = await finish("today");

    expect(finished.data?.already_finished).toBe(false);
    expect(finished.data?.data.personal_records).toEqual(awarded);
    await expect(recordsOf("today")).resolves.toEqual(awarded);

    const repeated = await finish("today");

    expect(repeated.data?.already_finished).toBe(true);
    expect(repeated.data?.data.personal_records).toEqual(awarded);
  });

  it("answers seeded records on a read, weights as the rows hold them", async () => {
    seed({ exercises: [{ name: "Deadlift", sets: [3] }], id: "done" });
    backend.personalRecords.push({
      exercise_slug: "deadlift",
      kind: "weight",
      reps: 3,
      weight: 265.5,
      workout_session_id: "done",
    });

    await expect(recordsOf("done")).resolves.toEqual([
      { exercise_slug: "deadlift", kind: "weight", reps: 3, weight: 265.5 },
    ]);
  });

  it("answers a bodyweight record with weight 0", async () => {
    seed({
      exercises: [{ name: "Pull-up", sets: [8] }],
      id: "last",
      startedAt: DAY_1,
    });
    weigh("last-e1", [0]);
    backend.seed({
      exercises: [{ name: "Pull-up", sets: [12] }],
      id: "today",
      startedAt: DAY_2,
    });
    weigh("today-e1", [0]);

    const finished = await finish("today");

    expect(finished.data?.data.personal_records).toEqual([
      { exercise_slug: "pull-up", kind: "reps", reps: 12, weight: 0 },
    ]);
  });

  it("answers none for a baseline finish", async () => {
    backend.seed({ exercises: [{ name: "Squat", sets: [5] }], id: "first" });
    weigh("first-e1", [80]);

    const finished = await finish("first");

    expect(finished.data?.data.personal_records).toEqual([]);
    await expect(recordsOf("first")).resolves.toEqual([]);
  });

  it("answers none for an open session, on a start and a read", async () => {
    backend.seedPlan({
      id: "plan-1",
      name: "Strength",
      routines: [
        { exercises: [{ sets: 1, slug: "squat" }], id: "w1", name: "Legs" },
      ],
    });

    const started = await publicApi().POST("/v1/workout-sessions", {
      body: { workout_id: "w1" },
    });

    expect(started.response.status).toBe(201);
    expect(started.data?.data.personal_records).toEqual([]);
    await expect(recordsOf(started.data?.data.id ?? "")).resolves.toEqual([]);
  });

  it("never answers another User's records", async () => {
    seed({
      exercises: [{ name: "Squat", sets: [5] }],
      id: "theirs",
      userId: "user_other",
    });
    backend.personalRecords.push({
      exercise_slug: "squat",
      kind: "weight",
      reps: 5,
      weight: 200,
      workout_session_id: "theirs",
    });

    await expect(read("theirs")).rejects.toMatchObject({ status: 404 });
  });
});
