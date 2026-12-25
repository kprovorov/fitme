import {
  MAX_EXERCISE_SLUG_LENGTH,
  MAX_NOTE_LENGTH,
  MAX_REPS,
  MAX_WEIGHT,
} from "@fitme/core/limits";
import type { WorkoutSet } from "@fitme/services/workouts";
import { describe, expect, it } from "vitest";

import type { UserServices, WorkoutInFull } from "../services.js";
import { fakeServices, signedInAs, testApp } from "../test/harness.js";
import { workoutPaths } from "../test/workout-paths.js";

const WORKOUT_ID = "6f1c0c9e-2b7a-4c1e-9a55-3c2d1e0f4a11";
const ROUTINE_ID = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const SET_ID = "3e4f5a6b-7c8d-4e9f-8a1b-2c3d4e5f6a7b";

const set: WorkoutSet = {
  id: SET_ID,
  logged_at: null,
  note: null,
  order: 1,
  reps_completed: null,
  reps_recommended: 8,
  rest_recommended: 90,
  weight_completed: null,
  weight_recommended: 80,
};

const exercise = {
  exercise_slug: "barbell-bench-press",
  id: "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a",
  order: 1,
  sets: [set],
};

/** The Exercise as a Workout answers it, with its Previous sets. */
const workoutExercise = {
  ...exercise,
  previous_sets: [{ number: 1, reps_completed: 8, weight_completed: 75 }],
};

const workoutFields = {
  finished_at: null,
  id: WORKOUT_ID,
  plan: { id: "0b9e1a52-7c1d-4f3e-8a2b-5d6c7e8f9a01", name: "Strength" },
  routine: { id: ROUTINE_ID, name: "Push" },
  started_at: "2026-10-01T10:00:00.123456+00:00",
  status: "in_progress",
} as const;

/** The Workout as the services answer it: with their internals. */
const workout: WorkoutInFull & { user_id: string } = {
  ...workoutFields,
  exercises: [workoutExercise],
  personal_records: [],
  user_id: "user_alice",
};

/** The same Workout as the API answers it. */
const shown = {
  ...workoutFields,
  exercises: [workoutExercise],
  personal_records: [],
  weight_unit: "lbs",
};

/** The Personal records the finish awarded, in the answer's unit. */
const personalRecords: WorkoutInFull["personal_records"] = [
  {
    exercise_slug: "barbell-bench-press",
    kind: "weight",
    reps: 6,
    weight: 185,
  },
  { exercise_slug: "pull-up", kind: "reps", reps: 12, weight: 0 },
];

const finishedWorkout: WorkoutInFull = {
  ...workout,
  finished_at: "2026-10-01T11:00:00+00:00",
  personal_records: personalRecords,
  status: "finished",
};

const shownFinished = {
  ...shown,
  finished_at: "2026-10-01T11:00:00+00:00",
  personal_records: personalRecords,
  status: "finished",
};

type App = ReturnType<typeof testApp>["app"];

type RequestBody = Record<string, string | number | null | undefined>;

const send = (
  app: App,
  method: string,
  path: string,
  body?: RequestBody,
  headers: Record<string, string> = {}
) => {
  const requestHeaders: Record<string, string> = signedInAs("user_alice");

  if (body !== undefined) {
    requestHeaders["content-type"] = "application/json";
  }

  return app.request(path, {
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { ...requestHeaders, ...headers },
    method,
  });
};

/** A facade whose `method` answers `result` and records what it was called with. */
const recording = <M extends keyof UserServices>(
  method: M,
  result: Awaited<ReturnType<UserServices[M]>>
) => {
  const calls: Parameters<UserServices[M]>[0][] = [];

  const services = fakeServices({
    [method]: (arg: Parameters<UserServices[M]>[0]) => {
      calls.push(arg);

      return Promise.resolve(result);
    },
  });

  return { calls, services };
};

describe.each(workoutPaths)("pOST $base", ({ base, inProgress, noun }) => {
  const name = "routine_id";

  it("answers 201 with the new Workout in full, with no Personal records", async () => {
    const { calls, services } = recording("startWorkout", {
      value: { resumed: false, status: "started", workout },
      weightUnit: "lbs",
    });

    const { app, servicesFor } = testApp({ services });

    const response = await send(app, "POST", base, {
      [name]: ROUTINE_ID,
    });

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toStrictEqual({ data: shown });
    expect(calls).toStrictEqual([ROUTINE_ID]);
    expect(servicesFor).toStrictEqual(["user_alice"]);
  });

  it("answers 200 with the same body when it resumes the open Workout", async () => {
    const { services } = recording("startWorkout", {
      value: { resumed: true, status: "started", workout },
      weightUnit: "lbs",
    });

    const { app } = testApp({ services });

    const response = await send(app, "POST", base, {
      [name]: ROUTINE_ID,
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({ data: shown });
  });

  it("answers kg for a User without a Profile", async () => {
    const { services } = recording("startWorkout", {
      value: { resumed: false, status: "started", workout },
      weightUnit: "kg",
    });

    const { app } = testApp({ services });

    const response = await send(app, "POST", base, {
      [name]: ROUTINE_ID,
    });

    const responseBody = await response.json();

    expect(responseBody.data.weight_unit).toBe("kg");
  });

  it("answers 409 naming the Routine in progress, unreported", async () => {
    const { services } = recording("startWorkout", {
      value: {
        workoutId: WORKOUT_ID,
        status: "workout_in_progress",
        routineName: "Day A",
      },
      weightUnit: "kg",
    });

    const { app, reported } = testApp({ services });

    const response = await send(app, "POST", base, {
      [name]: ROUTINE_ID,
    });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toStrictEqual({
      error: {
        code: inProgress,
        message: `Routine "Day A" is in progress (${noun} ${WORKOUT_ID}); finish it before starting another`,
      },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 409 for an open Workout whose Routine is gone", async () => {
    const { services } = recording("startWorkout", {
      value: {
        workoutId: WORKOUT_ID,
        status: "workout_in_progress",
        routineName: null,
      },
      weightUnit: "kg",
    });

    const { app } = testApp({ services });

    const response = await send(app, "POST", base, {
      [name]: ROUTINE_ID,
    });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toStrictEqual({
      error: {
        code: inProgress,
        message: `${noun} ${WORKOUT_ID} is in progress; finish it before starting another`,
      },
    });
  });

  it("answers 404 not_found for a Routine that's missing, another User's or of a deleted Plan, unreported", async () => {
    const { services } = recording("startWorkout", {
      value: { status: "not_found" },
      weightUnit: "kg",
    });

    const { app, reported } = testApp({ services });

    const response = await send(app, "POST", base, {
      [name]: ROUTINE_ID,
    });

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toStrictEqual({
      error: { code: "not_found", message: "Routine not found" },
    });
    expect(reported).toStrictEqual([]);
  });

  it.each([
    ["a malformed id", { [name]: "not-a-uuid" }, `${name}:`],
    ["an unknown field", { [name]: ROUTINE_ID, user_id: "user_bob" }, ""],
  ])(
    "answers 400 invalid_request for %s, unreported",
    async (_, body, field) => {
      const { app, reported } = testApp();

      const response = await send(app, "POST", base, body);

      expect(response.status).toBe(400);
      const { error } = await response.json();
      expect(error.code).toBe("invalid_request");
      expect(error.message).toContain(field);
      expect(reported).toStrictEqual([]);
    }
  );

  it("answers 401 without a token", async () => {
    const { app } = testApp();

    const response = await app.request(base, {
      body: JSON.stringify({ [name]: ROUTINE_ID }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });

    expect(response.status).toBe(401);
  });
});

describe.each(workoutPaths)("pOST $base without `routine_id`", ({ base }) => {
  it.each([
    ["`workout_id`, its old name", { workout_id: ROUTINE_ID }, "workout_id"],
    [
      "both routine_id and workout_id",
      { routine_id: ROUTINE_ID, workout_id: ROUTINE_ID },
      "workout_id",
    ],
    ["no routine_id", {}, "routine_id:"],
  ])(
    "answers 400 invalid_request for %s, with nothing written, unreported",
    async (_, body, text) => {
      const { calls, services } = recording("startWorkout", {
        value: { status: "not_found" },
        weightUnit: "kg",
      });

      const { app, reported } = testApp({ services });

      const response = await send(app, "POST", base, body);

      expect(response.status).toBe(400);
      const { error } = await response.json();
      expect(error.code).toBe("invalid_request");
      expect(error.message).toContain(text);
      expect(calls).toStrictEqual([]);
      expect(reported).toStrictEqual([]);
    }
  );
});

describe.each(workoutPaths)("pOST $base/:id/finish", ({ base, noun }) => {
  it("answers the finished Workout, with the Personal records the finish awarded, and already_finished: false", async () => {
    const { calls, services } = recording("finishWorkout", {
      value: {
        alreadyFinished: false,
        rotated: true,
        workout: finishedWorkout,
        status: "finished",
      },
      weightUnit: "lbs",
    });

    const { app } = testApp({ services });

    const response = await send(app, "POST", `${base}/${WORKOUT_ID}/finish`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      already_finished: false,
      data: shownFinished,
    });
    expect(calls).toStrictEqual([WORKOUT_ID]);
  });

  it("answers already_finished: true on a repeat, with the same Personal records", async () => {
    const { services } = recording("finishWorkout", {
      value: {
        alreadyFinished: true,
        rotated: false,
        workout: finishedWorkout,
        status: "finished",
      },
      weightUnit: "lbs",
    });

    const { app } = testApp({ services });

    const response = await send(app, "POST", `${base}/${WORKOUT_ID}/finish`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      already_finished: true,
      data: shownFinished,
    });
  });

  it("answers 404 not_found when the User has no such Workout, unreported", async () => {
    const { services } = recording("finishWorkout", {
      value: { status: "not_found" },
      weightUnit: "kg",
    });

    const { app, reported } = testApp({ services });

    const response = await send(app, "POST", `${base}/${WORKOUT_ID}/finish`);

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toStrictEqual({
      error: { code: "not_found", message: `${noun} not found` },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 invalid_request for an id that isn't a uuid, unreported", async () => {
    const { app, reported } = testApp();

    const response = await send(app, "POST", `${base}/not-a-uuid/finish`);

    expect(response.status).toBe(400);
    const responseBody = await response.json();
    expect(responseBody.error.code).toBe("invalid_request");
    expect(reported).toStrictEqual([]);
  });
});

describe.each(workoutPaths)("dELETE $base/:id", ({ base }) => {
  it("answers 204 with no body when it deletes the Workout", async () => {
    const { calls, services } = recording("deleteWorkout", true);
    const { app } = testApp({ services });

    const response = await send(app, "DELETE", `${base}/${WORKOUT_ID}`);

    expect(response.status).toBe(204);
    await expect(response.text()).resolves.toBe("");
    expect(calls).toStrictEqual([WORKOUT_ID]);
  });

  it("answers 204 too when nothing of the User's matched (a repeat, or another User's id), unreported", async () => {
    const { services } = recording("deleteWorkout", false);
    const { app, reported } = testApp({ services });

    const response = await send(app, "DELETE", `${base}/${WORKOUT_ID}`);

    expect(response.status).toBe(204);
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 invalid_request for an id that isn't a uuid, unreported", async () => {
    const { app, reported } = testApp();

    const response = await send(app, "DELETE", `${base}/nope`);

    expect(response.status).toBe(400);
    const responseBody = await response.json();
    expect(responseBody.error.code).toBe("invalid_request");
    expect(reported).toStrictEqual([]);
  });
});

describe.each(workoutPaths)("pATCH $sets/:id", ({ finished, noun, sets }) => {
  const logged: WorkoutSet = {
    ...set,
    logged_at: "2026-10-01T10:05:00+00:00",
    reps_completed: 8,
    weight_completed: 82.5,
  };

  it("logs the set and answers it with its weight unit", async () => {
    const storedSet = { ...logged, workout_exercise_id: exercise.id };

    const { calls, services } = recording("logSet", {
      value: {
        set: storedSet,
        status: "logged",
      },
      weightUnit: "lbs",
    });

    const { app, servicesFor } = testApp({ services });

    const response = await send(app, "PATCH", `${sets}/${SET_ID}`, {
      reps_completed: 8,
      weight_completed: 82.5,
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      data: { ...logged, weight_unit: "lbs" },
    });
    expect(calls).toStrictEqual([
      { repsCompleted: 8, setId: SET_ID, weightCompleted: 82.5 },
    ]);
    expect(servicesFor).toStrictEqual(["user_alice"]);
  });

  it.each([
    ["0 reps and 0 weight (bodyweight)", 0, 0],
    ["the limits themselves", MAX_REPS, MAX_WEIGHT],
  ])("accepts %s", async (_, reps, weight) => {
    const { calls, services } = recording("logSet", {
      value: { set: logged, status: "logged" },
      weightUnit: "kg",
    });

    const { app } = testApp({ services });

    const response = await send(app, "PATCH", `${sets}/${SET_ID}`, {
      reps_completed: reps,
      weight_completed: weight,
    });

    expect(response.status).toBe(200);
    expect(calls).toStrictEqual([
      { repsCompleted: reps, setId: SET_ID, weightCompleted: weight },
    ]);
  });

  it("answers 409 $finished for a set of a finished Workout, unreported", async () => {
    const { services } = recording("logSet", {
      value: {
        finishedAt: "2026-10-01T11:00:00+00:00",
        workoutId: WORKOUT_ID,
        status: "workout_finished",
      },
      weightUnit: "kg",
    });

    const { app, reported } = testApp({ services });

    const response = await send(app, "PATCH", `${sets}/${SET_ID}`, {
      reps_completed: 8,
      weight_completed: 80,
    });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toStrictEqual({
      error: {
        code: finished,
        message: `${noun} ${WORKOUT_ID} was finished at 2026-10-01T11:00:00+00:00; its sets can no longer be logged`,
      },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 404 not_found for a set the User doesn't have, unreported", async () => {
    const { services } = recording("logSet", {
      value: { status: "not_found" },
      weightUnit: "kg",
    });

    const { app, reported } = testApp({ services });

    const response = await send(app, "PATCH", `${sets}/${SET_ID}`, {
      reps_completed: 8,
      weight_completed: 80,
    });

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toStrictEqual({
      error: { code: "not_found", message: `${noun} set not found` },
    });
    expect(reported).toStrictEqual([]);
  });

  it.each([
    ["negative reps", { reps_completed: -1, weight_completed: 80 }],
    ["fractional reps", { reps_completed: 1.5, weight_completed: 80 }],
    [
      "reps over the limit",
      { reps_completed: MAX_REPS + 1, weight_completed: 80 },
    ],
    ["negative weight", { reps_completed: 8, weight_completed: -1 }],
    [
      "weight over the limit",
      { reps_completed: 8, weight_completed: MAX_WEIGHT + 1 },
    ],
    ["weight with 3 decimals", { reps_completed: 8, weight_completed: 80.125 }],
    ["no weight", { reps_completed: 8 }],
    [
      "an unknown field",
      { reps_completed: 8, set_id: SET_ID, weight_completed: 80 },
    ],
  ])("answers 400 invalid_request for %s, unreported", async (_, body) => {
    const { app, reported } = testApp();

    const response = await send(app, "PATCH", `${sets}/${SET_ID}`, body);

    expect(response.status).toBe(400);
    const responseBody = await response.json();
    expect(responseBody.error.code).toBe("invalid_request");
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 invalid_request for a set id that isn't a uuid, unreported", async () => {
    const { app, reported } = testApp();

    const response = await send(app, "PATCH", `${sets}/nope`, {
      reps_completed: 8,
      weight_completed: 80,
    });

    expect(response.status).toBe(400);
    const responseBody = await response.json();
    expect(responseBody.error.code).toBe("invalid_request");
    expect(reported).toStrictEqual([]);
  });

  it("answers 415 for a body that isn't JSON, unreported", async () => {
    const { app, reported } = testApp();

    const response = await send(app, "PATCH", `${sets}/${SET_ID}`, undefined, {
      "content-type": "text/plain",
    });

    expect(response.status).toBe(415);
    expect(reported).toStrictEqual([]);
  });
});

describe.each(workoutPaths)("dELETE $sets/:id", ({ finished, noun, sets }) => {
  const path = `${sets}/${SET_ID}`;

  it("answers 204 with no body when it removes the set", async () => {
    const { calls, services } = recording("removeSetFromWorkout", {
      status: "removed",
    });

    const { app, servicesFor } = testApp({ services });

    const response = await send(app, "DELETE", path);

    expect(response.status).toBe(204);
    await expect(response.text()).resolves.toBe("");
    expect(calls).toStrictEqual([SET_ID]);
    expect(servicesFor).toStrictEqual(["user_alice"]);
  });

  it("answers 204 too when nothing of the User's matched (a repeat, or another User's id), unreported", async () => {
    const { services } = recording("removeSetFromWorkout", {
      status: "not_found",
    });

    const { app, reported } = testApp({ services });

    const response = await send(app, "DELETE", path);

    expect(response.status).toBe(204);
    await expect(response.text()).resolves.toBe("");
    expect(reported).toStrictEqual([]);
  });

  it("answers 409 $finished for a set of a finished Workout, unreported", async () => {
    const { services } = recording("removeSetFromWorkout", {
      finishedAt: "2026-10-01T11:00:00+00:00",
      workoutId: WORKOUT_ID,
      status: "workout_finished",
    });

    const { app, reported } = testApp({ services });

    const response = await send(app, "DELETE", path);

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toStrictEqual({
      error: {
        code: finished,
        message: `${noun} ${WORKOUT_ID} was finished at 2026-10-01T11:00:00+00:00; it can no longer be changed`,
      },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 invalid_request for an id that isn't a uuid, unreported", async () => {
    const { app, reported } = testApp({ services: fakeServices({}) });

    const response = await send(app, "DELETE", `${sets}/nope`);

    expect(response.status).toBe(400);
    const responseBody = await response.json();
    expect(responseBody.error.code).toBe("invalid_request");
    expect(reported).toStrictEqual([]);
  });

  it("answers 401 without a token, before any service call", async () => {
    const { app, servicesFor } = testApp({ services: fakeServices({}) });

    const response = await app.request(path, { method: "DELETE" });

    expect(response.status).toBe(401);
    expect(servicesFor).toStrictEqual([]);
  });
});

describe.each(workoutPaths)("pUT $sets/:id/note", ({ noun, sets }) => {
  const NOTE = "Left shoulder clicked on rep 6";

  const noted: WorkoutSet = {
    ...set,
    logged_at: "2026-10-01T10:05:00+00:00",
    note: NOTE,
    reps_completed: 8,
    weight_completed: 82.5,
  };

  const path = `${sets}/${SET_ID}/note`;

  it("saves the note and answers the set with it and its weight unit", async () => {
    const { calls, services } = recording("setWorkoutSetNote", {
      value: { set: noted, status: "saved" },
      weightUnit: "lbs",
    });

    const { app, reported, servicesFor } = testApp({ services });

    const response = await send(app, "PUT", path, { note: NOTE });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      data: { ...noted, weight_unit: "lbs" },
    });
    // No expected note: the last save wins.
    expect(calls).toStrictEqual([{ note: NOTE, setId: SET_ID }]);
    expect(servicesFor).toStrictEqual(["user_alice"]);
    expect(reported).toStrictEqual([]);
  });

  it("answers the same for a repeat", async () => {
    const { services } = recording("setWorkoutSetNote", {
      value: { set: noted, status: "saved" },
      weightUnit: "kg",
    });

    const { app } = testApp({ services });

    const first = await send(app, "PUT", path, { note: NOTE });
    const second = await send(app, "PUT", path, { note: NOTE });

    expect(second.status).toBe(200);
    await expect(second.json()).resolves.toStrictEqual(await first.json());
  });

  it("clears the note for blank text, answering it as null", async () => {
    const { calls, services } = recording("setWorkoutSetNote", {
      value: { set: { ...noted, note: null }, status: "saved" },
      weightUnit: "kg",
    });

    const { app } = testApp({ services });

    const response = await send(app, "PUT", path, { note: "  \n " });

    expect(response.status).toBe(200);
    const answer = await response.json();
    expect(answer.data.note).toBeNull();
    expect(calls).toStrictEqual([{ note: "  \n ", setId: SET_ID }]);
  });

  it("takes a note at the limit, counted once trimmed and by code point", async () => {
    const { services } = recording("setWorkoutSetNote", {
      value: { set: noted, status: "saved" },
      weightUnit: "kg",
    });

    const { app } = testApp({ services });

    const atLimit = `  ${"💪".repeat(MAX_NOTE_LENGTH)}  `;

    const response = await send(app, "PUT", path, { note: atLimit });

    expect(response.status).toBe(200);
  });

  it("answers 404 not_found for a set the User doesn't have, unreported", async () => {
    const { services } = recording("setWorkoutSetNote", {
      value: { status: "not_found" },
      weightUnit: "kg",
    });

    const { app, reported } = testApp({ services });

    const response = await send(app, "PUT", path, { note: NOTE });

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toStrictEqual({
      error: { code: "not_found", message: `${noun} set not found` },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 409 set_not_logged for a set with no reps logged, unreported", async () => {
    const { services } = recording("setWorkoutSetNote", {
      value: { status: "not_logged" },
      weightUnit: "kg",
    });

    const { app, reported } = testApp({ services });

    const response = await send(app, "PUT", path, { note: NOTE });

    expect(response.status).toBe(409);
    const answer = await response.json();
    // The message names the set and never quotes the note's text.
    expect(answer).toStrictEqual({
      error: {
        code: "set_not_logged",
        message: `${noun} set ${SET_ID} has no reps logged; only a logged set can carry a note`,
      },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers a reported 500 when the service answers a conflict it can't have", async () => {
    const { services } = recording("setWorkoutSetNote", {
      value: { note: "Someone else's", status: "conflict" },
      weightUnit: "kg",
    });

    const { app, reported } = testApp({ services });

    const response = await send(app, "PUT", path, { note: NOTE });

    expect(response.status).toBe(500);
    await expect(response.text()).resolves.not.toContain("Someone else");
    expect(reported).toHaveLength(1);
  });

  it.each([
    ["a note over the limit", { note: "a".repeat(MAX_NOTE_LENGTH + 1) }],
    ["a NUL character", { note: "Bar\u0000low" }],
    ["a missing note", {}],
    ["a note that isn't a string", { note: 5 }],
    ["a null note", { note: null }],
    ["an unknown field", { expected_note: "Bar", note: "Bar low" }],
  ])(
    "answers 400 invalid_request for %s, before any service call, unreported",
    async (_, body) => {
      const { app, reported } = testApp({ services: fakeServices({}) });

      const response = await send(app, "PUT", path, body);

      expect(response.status).toBe(400);
      const answer = await response.json();
      expect(answer.error.code).toBe("invalid_request");
      expect(reported).toStrictEqual([]);
    }
  );

  it("never repeats the note's text in its refusal", async () => {
    const { app } = testApp({ services: fakeServices({}) });

    const secret = `left shoulder clicked ${"x".repeat(MAX_NOTE_LENGTH)}`;
    const response = await send(app, "PUT", path, { note: secret });

    expect(response.status).toBe(400);
    await expect(response.text()).resolves.not.toContain("shoulder");
  });

  it("answers 400 invalid_request for a set id that isn't a uuid, unreported", async () => {
    const { app, reported } = testApp({ services: fakeServices({}) });

    const response = await send(app, "PUT", `${sets}/nope/note`, {
      note: NOTE,
    });

    expect(response.status).toBe(400);
    const answer = await response.json();
    expect(answer.error.code).toBe("invalid_request");
    expect(reported).toStrictEqual([]);
  });

  it("answers 415 for a body that isn't JSON, unreported", async () => {
    const { app, reported } = testApp({ services: fakeServices({}) });

    const response = await send(app, "PUT", path, undefined, {
      "content-type": "text/plain",
    });

    expect(response.status).toBe(415);
    expect(reported).toStrictEqual([]);
  });

  it("answers 401 without a token, before any service call", async () => {
    const { app, servicesFor } = testApp({ services: fakeServices({}) });

    const response = await app.request(path, {
      body: JSON.stringify({ note: NOTE }),
      headers: { "content-type": "application/json" },
      method: "PUT",
    });

    expect(response.status).toBe(401);
    expect(servicesFor).toStrictEqual([]);
  });
});

describe.each(workoutPaths)(
  "pOST $base/:id/exercises",
  ({ base, finished, noun }) => {
    const path = `${base}/${WORKOUT_ID}/exercises`;

    const added = {
      exercise_slug: "barbell-back-squat",
      id: "4f5a6b7c-8d9e-4f0a-9b1c-2d3e4f5a6b7c",
      order: 4,
      sets: [],
    };

    it("appends the Exercise and answers 201 with it, its sets and the weight unit", async () => {
      const storedExercise = { ...added, workout_session_id: WORKOUT_ID };

      const { calls, services } = recording("addExerciseToWorkout", {
        value: {
          exercise: storedExercise,
          status: "added",
        },
        weightUnit: "lbs",
      });

      const { app, servicesFor } = testApp({ services });

      const response = await send(app, "POST", path, {
        exercise_slug: "barbell-back-squat",
      });

      expect(response.status).toBe(201);
      await expect(response.json()).resolves.toStrictEqual({
        data: { ...added, weight_unit: "lbs" },
      });
      expect(calls).toStrictEqual([
        { exerciseSlug: "barbell-back-squat", workoutId: WORKOUT_ID },
      ]);
      expect(servicesFor).toStrictEqual(["user_alice"]);
    });

    it("answers 404 not_found for a Workout the User doesn't have, unreported", async () => {
      const { services } = recording("addExerciseToWorkout", {
        value: { status: "not_found" },
        weightUnit: "kg",
      });

      const { app, reported } = testApp({ services });

      const response = await send(app, "POST", path, {
        exercise_slug: "barbell-back-squat",
      });

      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toStrictEqual({
        error: { code: "not_found", message: `${noun} not found` },
      });
      expect(reported).toStrictEqual([]);
    });

    it("answers 409 for a finished Workout, unreported", async () => {
      const { services } = recording("addExerciseToWorkout", {
        value: {
          finishedAt: "2026-10-01T11:00:00+00:00",
          status: "workout_finished",
        },
        weightUnit: "kg",
      });

      const { app, reported } = testApp({ services });

      const response = await send(app, "POST", path, {
        exercise_slug: "barbell-back-squat",
      });

      expect(response.status).toBe(409);
      await expect(response.json()).resolves.toStrictEqual({
        error: {
          code: finished,
          message: `${noun} ${WORKOUT_ID} was finished at 2026-10-01T11:00:00+00:00; it can no longer be changed`,
        },
      });
      expect(reported).toStrictEqual([]);
    });

    it("answers 400 unknown_exercises naming the slug, before any service call, unreported", async () => {
      // addExerciseToWorkout isn't faked: calling it would fail the request with a 500
      const { app, reported } = testApp({ services: fakeServices({}) });

      const response = await send(app, "POST", path, {
        exercise_slug: "made-up-press",
      });

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toStrictEqual({
        error: {
          code: "unknown_exercises",
          message: "Unknown exercise_slug(s): made-up-press",
        },
      });
      expect(reported).toStrictEqual([]);
    });

    it("answers a reported 503 library_unavailable when the new Library can't load, before any service call", async () => {
      const { app, exerciseLibrary, reported } = testApp({
        exerciseLibraryLoads: "fail",
        services: fakeServices({}),
      });

      const response = await send(app, "POST", path, {
        exercise_slug: "barbell-back-squat",
      });

      expect(response.status).toBe(503);
      const responseBody = await response.json();
      expect(responseBody.error.code).toBe("library_unavailable");
      expect(reported).toStrictEqual([exerciseLibrary.state.outage]);
    });

    it("refuses a slug the Library replaced as unknown_exercises, before any service call", async () => {
      // addExerciseToWorkout isn't faked: calling it would fail the request with a 500
      const { app, reported } = testApp({ services: fakeServices({}) });

      // bench-press is an old slug the test Library doesn't have
      const response = await send(app, "POST", path, {
        exercise_slug: "bench-press",
      });

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toStrictEqual({
        error: {
          code: "unknown_exercises",
          message: "Unknown exercise_slug(s): bench-press",
        },
      });
      expect(reported).toStrictEqual([]);
    });

    it.each([
      ["no slug", {}],
      ["a slug that isn't one", { exercise_slug: "Bench Press" }],
      [
        "a slug over the length limit",
        { exercise_slug: "a".repeat(MAX_EXERCISE_SLUG_LENGTH + 1) },
      ],
      ["an unknown field", { exercise_slug: "barbell-back-squat", order: 1 }],
    ])("answers 400 invalid_request for %s, unreported", async (_, body) => {
      const { app, reported } = testApp({ services: fakeServices({}) });

      const response = await send(app, "POST", path, body);

      expect(response.status).toBe(400);
      const responseBody = await response.json();
      expect(responseBody.error.code).toBe("invalid_request");
      expect(reported).toStrictEqual([]);
    });

    it("answers 400 invalid_request for a Workout id that isn't a uuid, unreported", async () => {
      const { app, reported } = testApp({ services: fakeServices({}) });

      const response = await send(app, "POST", `${base}/nope/exercises`, {
        exercise_slug: "barbell-back-squat",
      });

      expect(response.status).toBe(400);
      const responseBody = await response.json();
      expect(responseBody.error.code).toBe("invalid_request");
      expect(reported).toStrictEqual([]);
    });

    it("answers 415 for a body that isn't JSON, unreported", async () => {
      const { app, reported } = testApp({ services: fakeServices({}) });

      const response = await send(app, "POST", path, undefined, {
        "content-type": "text/plain",
      });

      expect(response.status).toBe(415);
      expect(reported).toStrictEqual([]);
    });
  }
);

const WORKOUT_EXERCISE_ID = exercise.id;

describe.each(workoutPaths)(
  "dELETE $exercises/:id",
  ({ exercises, finished, noun }) => {
    const path = `${exercises}/${WORKOUT_EXERCISE_ID}`;

    it("answers 204 with no body when it removes the Exercise", async () => {
      const { calls, services } = recording("removeExerciseFromWorkout", {
        status: "removed",
      });

      const { app, servicesFor } = testApp({ services });

      const response = await send(app, "DELETE", path);

      expect(response.status).toBe(204);
      await expect(response.text()).resolves.toBe("");
      expect(calls).toStrictEqual([WORKOUT_EXERCISE_ID]);
      expect(servicesFor).toStrictEqual(["user_alice"]);
    });

    it("answers 204 too when nothing of the User's matched (a repeat, or another User's id), unreported", async () => {
      const { services } = recording("removeExerciseFromWorkout", {
        status: "not_found",
      });

      const { app, reported } = testApp({ services });

      const response = await send(app, "DELETE", path);

      expect(response.status).toBe(204);
      expect(reported).toStrictEqual([]);
    });

    it("answers 409 $finished for an Exercise of a finished Workout, unreported", async () => {
      const { services } = recording("removeExerciseFromWorkout", {
        finishedAt: "2026-10-01T11:00:00+00:00",
        workoutId: WORKOUT_ID,
        status: "workout_finished",
      });

      const { app, reported } = testApp({ services });

      const response = await send(app, "DELETE", path);

      expect(response.status).toBe(409);
      await expect(response.json()).resolves.toStrictEqual({
        error: {
          code: finished,
          message: `${noun} ${WORKOUT_ID} was finished at 2026-10-01T11:00:00+00:00; it can no longer be changed`,
        },
      });
      expect(reported).toStrictEqual([]);
    });

    it("answers 400 invalid_request for an id that isn't a uuid, unreported", async () => {
      const { app, reported } = testApp({ services: fakeServices({}) });

      const response = await send(app, "DELETE", `${exercises}/nope`);

      expect(response.status).toBe(400);
      const responseBody = await response.json();
      expect(responseBody.error.code).toBe("invalid_request");
      expect(reported).toStrictEqual([]);
    });
  }
);

describe.each(workoutPaths)(
  "pUT $exercises/:id",
  ({ exercises, finished, noun }) => {
    const path = `${exercises}/${WORKOUT_EXERCISE_ID}`;

    const replaced = {
      ...exercise,
      exercise_slug: "barbell-back-squat",
      sets: [{ ...set, reps_recommended: 0, weight_recommended: 0 }],
    };

    it("replaces the Exercise and answers 200 with it, its sets and the weight unit", async () => {
      const { calls, services } = recording("replaceExerciseInWorkout", {
        value: { exercise: replaced, status: "replaced" },
        weightUnit: "lbs",
      });

      const { app, servicesFor } = testApp({ services });

      const response = await send(app, "PUT", path, {
        exercise_slug: "barbell-back-squat",
      });

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toStrictEqual({
        data: { ...replaced, weight_unit: "lbs" },
      });
      expect(calls).toStrictEqual([
        {
          exerciseSlug: "barbell-back-squat",
          workoutExerciseId: WORKOUT_EXERCISE_ID,
        },
      ]);
      expect(servicesFor).toStrictEqual(["user_alice"]);
    });

    it("answers 404 not_found for a Workout Exercise the User doesn't have, unreported", async () => {
      const { services } = recording("replaceExerciseInWorkout", {
        value: { status: "not_found" },
        weightUnit: "kg",
      });

      const { app, reported } = testApp({ services });

      const response = await send(app, "PUT", path, {
        exercise_slug: "barbell-back-squat",
      });

      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toStrictEqual({
        error: {
          code: "not_found",
          message: `${noun} Exercise not found`,
        },
      });
      expect(reported).toStrictEqual([]);
    });

    it("answers 409 $finished for a finished Workout, unreported", async () => {
      const { services } = recording("replaceExerciseInWorkout", {
        value: {
          finishedAt: "2026-10-01T11:00:00+00:00",
          workoutId: WORKOUT_ID,
          status: "workout_finished",
        },
        weightUnit: "kg",
      });

      const { app, reported } = testApp({ services });

      const response = await send(app, "PUT", path, {
        exercise_slug: "barbell-back-squat",
      });

      expect(response.status).toBe(409);
      await expect(response.json()).resolves.toStrictEqual({
        error: {
          code: finished,
          message: `${noun} ${WORKOUT_ID} was finished at 2026-10-01T11:00:00+00:00; it can no longer be changed`,
        },
      });
      expect(reported).toStrictEqual([]);
    });

    it("answers 400 unknown_exercises naming the slug, before any service call, unreported", async () => {
      // replaceExerciseInWorkout isn't faked: calling it would fail the request with a 500
      const { app, reported } = testApp({ services: fakeServices({}) });

      const response = await send(app, "PUT", path, {
        exercise_slug: "made-up-press",
      });

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toStrictEqual({
        error: {
          code: "unknown_exercises",
          message: "Unknown exercise_slug(s): made-up-press",
        },
      });
      expect(reported).toStrictEqual([]);
    });

    it("answers a reported 503 library_unavailable when the new Library can't load, before any service call", async () => {
      const { app, exerciseLibrary, reported } = testApp({
        exerciseLibraryLoads: "fail",
        services: fakeServices({}),
      });

      const response = await send(app, "PUT", path, {
        exercise_slug: "barbell-back-squat",
      });

      expect(response.status).toBe(503);
      const responseBody = await response.json();
      expect(responseBody.error.code).toBe("library_unavailable");
      expect(reported).toStrictEqual([exerciseLibrary.state.outage]);
    });

    it("refuses a slug the Library replaced as unknown_exercises, before any service call", async () => {
      // replaceExerciseInWorkout isn't faked: calling it would fail the request with a 500
      const { app, reported } = testApp({ services: fakeServices({}) });

      // bench-press is an old slug the test Library doesn't have
      const response = await send(app, "PUT", path, {
        exercise_slug: "bench-press",
      });

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toStrictEqual({
        error: {
          code: "unknown_exercises",
          message: "Unknown exercise_slug(s): bench-press",
        },
      });
      expect(reported).toStrictEqual([]);
    });

    it.each([
      ["no slug", {}],
      ["a slug that isn't one", { exercise_slug: "Bench Press" }],
      [
        "a slug over the length limit",
        { exercise_slug: "a".repeat(MAX_EXERCISE_SLUG_LENGTH + 1) },
      ],
      ["an unknown field", { exercise_slug: "barbell-back-squat", order: 1 }],
    ])("answers 400 invalid_request for %s, unreported", async (_, body) => {
      const { app, reported } = testApp({ services: fakeServices({}) });

      const response = await send(app, "PUT", path, body);

      expect(response.status).toBe(400);
      const responseBody = await response.json();
      expect(responseBody.error.code).toBe("invalid_request");
      expect(reported).toStrictEqual([]);
    });

    it("answers 400 invalid_request for an id that isn't a uuid, unreported", async () => {
      const { app, reported } = testApp({ services: fakeServices({}) });

      const response = await send(app, "PUT", `${exercises}/nope`, {
        exercise_slug: "barbell-back-squat",
      });

      expect(response.status).toBe(400);
      const responseBody = await response.json();
      expect(responseBody.error.code).toBe("invalid_request");
      expect(reported).toStrictEqual([]);
    });
  }
);

describe.each(workoutPaths)(
  "pOST $exercises/:id/sets",
  ({ exercises, finished, noun }) => {
    const path = `${exercises}/${WORKOUT_EXERCISE_ID}/sets`;

    const added: WorkoutSet = {
      id: SET_ID,
      logged_at: "2026-10-01T10:05:00.123456+00:00",
      note: null,
      order: 2,
      reps_completed: 8,
      reps_recommended: null,
      rest_recommended: null,
      weight_completed: 82.5,
      weight_recommended: null,
    };

    it("appends the logged set and answers 201 with it and the weight unit", async () => {
      const { calls, services } = recording("addSetToWorkoutExercise", {
        value: { set: added, status: "added" },
        weightUnit: "lbs",
      });

      const { app, servicesFor } = testApp({ services });

      const response = await send(app, "POST", path, {
        reps_completed: 8,
        weight_completed: 82.5,
      });

      expect(response.status).toBe(201);
      await expect(response.json()).resolves.toStrictEqual({
        data: { ...added, weight_unit: "lbs" },
      });
      expect(calls).toStrictEqual([
        {
          repsCompleted: 8,
          workoutExerciseId: WORKOUT_EXERCISE_ID,
          weightCompleted: 82.5,
        },
      ]);
      expect(servicesFor).toStrictEqual(["user_alice"]);
    });

    it.each([
      ["0 reps and 0 weight (bodyweight)", 0, 0],
      ["the limits themselves", MAX_REPS, MAX_WEIGHT],
    ])("accepts %s", async (_, reps, weight) => {
      const { calls, services } = recording("addSetToWorkoutExercise", {
        value: { set: added, status: "added" },
        weightUnit: "kg",
      });

      const { app } = testApp({ services });

      const response = await send(app, "POST", path, {
        reps_completed: reps,
        weight_completed: weight,
      });

      expect(response.status).toBe(201);
      expect(calls).toStrictEqual([
        {
          repsCompleted: reps,
          workoutExerciseId: WORKOUT_EXERCISE_ID,
          weightCompleted: weight,
        },
      ]);
    });

    it("answers 404 not_found for a Workout Exercise the User doesn't have, unreported", async () => {
      const { services } = recording("addSetToWorkoutExercise", {
        value: { status: "not_found" },
        weightUnit: "kg",
      });

      const { app, reported } = testApp({ services });

      const response = await send(app, "POST", path, {
        reps_completed: 8,
        weight_completed: 80,
      });

      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toStrictEqual({
        error: {
          code: "not_found",
          message: `${noun} Exercise not found`,
        },
      });
      expect(reported).toStrictEqual([]);
    });

    it("answers 409 $finished for a finished Workout, unreported", async () => {
      const { services } = recording("addSetToWorkoutExercise", {
        value: {
          finishedAt: "2026-10-01T11:00:00+00:00",
          workoutId: WORKOUT_ID,
          status: "workout_finished",
        },
        weightUnit: "kg",
      });

      const { app, reported } = testApp({ services });

      const response = await send(app, "POST", path, {
        reps_completed: 8,
        weight_completed: 80,
      });

      expect(response.status).toBe(409);
      await expect(response.json()).resolves.toStrictEqual({
        error: {
          code: finished,
          message: `${noun} ${WORKOUT_ID} was finished at 2026-10-01T11:00:00+00:00; it can no longer be changed`,
        },
      });
      expect(reported).toStrictEqual([]);
    });

    it.each([
      ["negative reps", { reps_completed: -1, weight_completed: 80 }],
      ["fractional reps", { reps_completed: 1.5, weight_completed: 80 }],
      [
        "reps over the limit",
        { reps_completed: MAX_REPS + 1, weight_completed: 80 },
      ],
      ["negative weight", { reps_completed: 8, weight_completed: -1 }],
      [
        "weight over the limit",
        { reps_completed: 8, weight_completed: MAX_WEIGHT + 1 },
      ],
      [
        "weight with 3 decimals",
        { reps_completed: 8, weight_completed: 80.125 },
      ],
      ["no weight", { reps_completed: 8 }],
      [
        "targets",
        { reps_completed: 8, reps_recommended: 8, weight_completed: 80 },
      ],
    ])(
      "answers 400 invalid_request for %s, before any service call, unreported",
      async (_, body) => {
        // addSetToWorkoutExercise isn't faked: calling it would fail the request with a 500
        const { app, reported } = testApp({ services: fakeServices({}) });

        const response = await send(app, "POST", path, body);

        expect(response.status).toBe(400);
        const responseBody = await response.json();
        expect(responseBody.error.code).toBe("invalid_request");
        expect(reported).toStrictEqual([]);
      }
    );

    it("answers 400 invalid_request for an id that isn't a uuid, unreported", async () => {
      const { app, reported } = testApp({ services: fakeServices({}) });

      const response = await send(app, "POST", `${exercises}/nope/sets`, {
        reps_completed: 8,
        weight_completed: 80,
      });

      expect(response.status).toBe(400);
      const responseBody = await response.json();
      expect(responseBody.error.code).toBe("invalid_request");
      expect(reported).toStrictEqual([]);
    });

    it("answers 415 for a body that isn't JSON, unreported", async () => {
      const { app, reported } = testApp({ services: fakeServices({}) });

      const response = await send(app, "POST", path, undefined, {
        "content-type": "text/plain",
      });

      expect(response.status).toBe(415);
      expect(reported).toStrictEqual([]);
    });
  }
);
