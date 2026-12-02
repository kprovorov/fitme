import {
  MAX_EXERCISE_SLUG_LENGTH,
  MAX_NOTE_LENGTH,
  MAX_REPS,
  MAX_WEIGHT,
} from "@fitme/core/limits";
import type { WorkoutSessionSet } from "@fitme/services/workout-sessions";
import { describe, expect, it } from "vitest";

import type { UserServices, WorkoutSessionInFull } from "../services.js";
import { fakeServices, signedInAs, testApp } from "../test/harness.js";

const SESSION_ID = "6f1c0c9e-2b7a-4c1e-9a55-3c2d1e0f4a11";
const WORKOUT_ID = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const SET_ID = "3e4f5a6b-7c8d-4e9f-8a1b-2c3d4e5f6a7b";

const set: WorkoutSessionSet = {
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

/** The Exercise as a Workout Session answers it, with its Previous sets. */
const sessionExercise = {
  ...exercise,
  previous_sets: [{ number: 1, reps_completed: 8, weight_completed: 75 }],
};

const sessionFields = {
  finished_at: null,
  id: SESSION_ID,
  plan: { id: "0b9e1a52-7c1d-4f3e-8a2b-5d6c7e8f9a01", name: "Strength" },
  routine: { id: WORKOUT_ID, name: "Push" },
  started_at: "2026-10-01T10:00:00.123456+00:00",
  status: "in_progress",
} as const;

/** The Workout Session as the services answer it: with their internals. */
const session: WorkoutSessionInFull & { user_id: string } = {
  ...sessionFields,
  exercises: [sessionExercise],
  personal_records: [],
  user_id: "user_alice",
};

/** The same Workout Session as the API answers it, its Routine under both names. */
const shown = {
  ...sessionFields,
  exercises: [sessionExercise],
  personal_records: [],
  weight_unit: "lbs",
  workout: sessionFields.routine,
};

/** The Personal records the finish awarded, in the answer's unit. */
const personalRecords: WorkoutSessionInFull["personal_records"] = [
  {
    exercise_slug: "barbell-bench-press",
    kind: "weight",
    reps: 6,
    weight: 185,
  },
  { exercise_slug: "pull-up", kind: "reps", reps: 12, weight: 0 },
];

const finishedSession: WorkoutSessionInFull = {
  ...session,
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

// Every start runs under the Routine's new name and its old one (ADR 0029):
// the `workout_id` cases go with the contract.
describe.each([["routine_id"], ["workout_id"]])(
  "pOST /v1/workout-sessions with %s",
  (name) => {
    it("answers 201 with the new Workout Session in full, with no Personal records", async () => {
      const { calls, services } = recording("startWorkoutSession", {
        value: { resumed: false, session, status: "started" },
        weightUnit: "lbs",
      });

      const { app, servicesFor } = testApp({ services });

      const response = await send(app, "POST", "/v1/workout-sessions", {
        [name]: WORKOUT_ID,
      });

      expect(response.status).toBe(201);
      await expect(response.json()).resolves.toStrictEqual({ data: shown });
      expect(calls).toStrictEqual([WORKOUT_ID]);
      expect(servicesFor).toStrictEqual(["user_alice"]);
    });

    it("answers 200 with the same body when it resumes the open Workout Session", async () => {
      const { services } = recording("startWorkoutSession", {
        value: { resumed: true, session, status: "started" },
        weightUnit: "lbs",
      });

      const { app } = testApp({ services });

      const response = await send(app, "POST", "/v1/workout-sessions", {
        [name]: WORKOUT_ID,
      });

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toStrictEqual({ data: shown });
    });

    it("answers kg for a User without a Profile", async () => {
      const { services } = recording("startWorkoutSession", {
        value: { resumed: false, session, status: "started" },
        weightUnit: "kg",
      });

      const { app } = testApp({ services });

      const response = await send(app, "POST", "/v1/workout-sessions", {
        [name]: WORKOUT_ID,
      });

      const responseBody = await response.json();

      expect(responseBody.data.weight_unit).toBe("kg");
    });

    it("answers 409 session_in_progress naming the Routine in progress, unreported", async () => {
      const { services } = recording("startWorkoutSession", {
        value: {
          sessionId: SESSION_ID,
          status: "session_in_progress",
          routineName: "Day A",
        },
        weightUnit: "kg",
      });

      const { app, reported } = testApp({ services });

      const response = await send(app, "POST", "/v1/workout-sessions", {
        [name]: WORKOUT_ID,
      });

      expect(response.status).toBe(409);
      await expect(response.json()).resolves.toStrictEqual({
        error: {
          code: "session_in_progress",
          message: `Routine "Day A" is in progress (Workout Session ${SESSION_ID}); finish it before starting another`,
        },
      });
      expect(reported).toStrictEqual([]);
    });

    it("answers 409 session_in_progress for an open Workout Session whose Routine is gone", async () => {
      const { services } = recording("startWorkoutSession", {
        value: {
          sessionId: SESSION_ID,
          status: "session_in_progress",
          routineName: null,
        },
        weightUnit: "kg",
      });

      const { app } = testApp({ services });

      const response = await send(app, "POST", "/v1/workout-sessions", {
        [name]: WORKOUT_ID,
      });

      expect(response.status).toBe(409);
      await expect(response.json()).resolves.toStrictEqual({
        error: {
          code: "session_in_progress",
          message: `Workout Session ${SESSION_ID} is in progress; finish it before starting another`,
        },
      });
    });

    it("answers 404 not_found for a Routine that's missing, another User's or of a deleted Plan, unreported", async () => {
      const { services } = recording("startWorkoutSession", {
        value: { status: "not_found" },
        weightUnit: "kg",
      });

      const { app, reported } = testApp({ services });

      const response = await send(app, "POST", "/v1/workout-sessions", {
        [name]: WORKOUT_ID,
      });

      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toStrictEqual({
        error: { code: "not_found", message: "Routine not found" },
      });
      expect(reported).toStrictEqual([]);
    });

    it.each([
      ["a malformed id", { [name]: "not-a-uuid" }, `${name}:`],
      ["an unknown field", { [name]: WORKOUT_ID, user_id: "user_bob" }, ""],
    ])(
      "answers 400 invalid_request for %s, unreported",
      async (_, body, field) => {
        const { app, reported } = testApp();

        const response = await send(app, "POST", "/v1/workout-sessions", body);

        expect(response.status).toBe(400);
        const { error } = await response.json();
        expect(error.code).toBe("invalid_request");
        expect(error.message).toContain(field);
        expect(reported).toStrictEqual([]);
      }
    );

    it("answers 401 without a token", async () => {
      const { app } = testApp();

      const response = await app.request("/v1/workout-sessions", {
        body: JSON.stringify({ [name]: WORKOUT_ID }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });

      expect(response.status).toBe(401);
    });
  }
);

describe("pOST /v1/workout-sessions under both names, or neither", () => {
  it.each([
    [
      "both routine_id and workout_id",
      { routine_id: WORKOUT_ID, workout_id: WORKOUT_ID },
      "not both",
    ],
    ["neither routine_id nor workout_id", {}, "routine_id:"],
  ])(
    "answers 400 invalid_request for %s, with nothing written, unreported",
    async (_, body, text) => {
      const { calls, services } = recording("startWorkoutSession", {
        value: { status: "not_found" },
        weightUnit: "kg",
      });

      const { app, reported } = testApp({ services });

      const response = await send(app, "POST", "/v1/workout-sessions", body);

      expect(response.status).toBe(400);
      const { error } = await response.json();
      expect(error.code).toBe("invalid_request");
      expect(error.message).toContain(text);
      expect(calls).toStrictEqual([]);
      expect(reported).toStrictEqual([]);
    }
  );
});

describe("pOST /v1/workout-sessions/:id/finish", () => {
  it("answers the finished Workout Session, with the Personal records the finish awarded, and already_finished: false", async () => {
    const { calls, services } = recording("finishWorkoutSession", {
      value: {
        alreadyFinished: false,
        rotated: true,
        session: finishedSession,
        status: "finished",
      },
      weightUnit: "lbs",
    });

    const { app } = testApp({ services });

    const response = await send(
      app,
      "POST",
      `/v1/workout-sessions/${SESSION_ID}/finish`
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      already_finished: false,
      data: shownFinished,
    });
    expect(calls).toStrictEqual([SESSION_ID]);
  });

  it("answers already_finished: true on a repeat, with the same Personal records", async () => {
    const { services } = recording("finishWorkoutSession", {
      value: {
        alreadyFinished: true,
        rotated: false,
        session: finishedSession,
        status: "finished",
      },
      weightUnit: "lbs",
    });

    const { app } = testApp({ services });

    const response = await send(
      app,
      "POST",
      `/v1/workout-sessions/${SESSION_ID}/finish`
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      already_finished: true,
      data: shownFinished,
    });
  });

  it("answers 404 not_found when the User has no such Workout Session, unreported", async () => {
    const { services } = recording("finishWorkoutSession", {
      value: { status: "not_found" },
      weightUnit: "kg",
    });

    const { app, reported } = testApp({ services });

    const response = await send(
      app,
      "POST",
      `/v1/workout-sessions/${SESSION_ID}/finish`
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toStrictEqual({
      error: { code: "not_found", message: "Workout Session not found" },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 invalid_request for an id that isn't a uuid, unreported", async () => {
    const { app, reported } = testApp();

    const response = await send(
      app,
      "POST",
      "/v1/workout-sessions/not-a-uuid/finish"
    );

    expect(response.status).toBe(400);
    const responseBody = await response.json();
    expect(responseBody.error.code).toBe("invalid_request");
    expect(reported).toStrictEqual([]);
  });
});

describe("dELETE /v1/workout-sessions/:id", () => {
  it("answers 204 with no body when it deletes the Workout Session", async () => {
    const { calls, services } = recording("deleteWorkoutSession", true);
    const { app } = testApp({ services });

    const response = await send(
      app,
      "DELETE",
      `/v1/workout-sessions/${SESSION_ID}`
    );

    expect(response.status).toBe(204);
    await expect(response.text()).resolves.toBe("");
    expect(calls).toStrictEqual([SESSION_ID]);
  });

  it("answers 204 too when nothing of the User's matched (a repeat, or another User's id), unreported", async () => {
    const { services } = recording("deleteWorkoutSession", false);
    const { app, reported } = testApp({ services });

    const response = await send(
      app,
      "DELETE",
      `/v1/workout-sessions/${SESSION_ID}`
    );

    expect(response.status).toBe(204);
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 invalid_request for an id that isn't a uuid, unreported", async () => {
    const { app, reported } = testApp();

    const response = await send(app, "DELETE", "/v1/workout-sessions/nope");

    expect(response.status).toBe(400);
    const responseBody = await response.json();
    expect(responseBody.error.code).toBe("invalid_request");
    expect(reported).toStrictEqual([]);
  });
});

describe("pATCH /v1/workout-session-sets/:id", () => {
  const logged: WorkoutSessionSet = {
    ...set,
    logged_at: "2026-10-01T10:05:00+00:00",
    reps_completed: 8,
    weight_completed: 82.5,
  };

  it("logs the set and answers it with its weight unit", async () => {
    const storedSet = { ...logged, workout_session_exercise_id: exercise.id };

    const { calls, services } = recording("logSet", {
      value: {
        set: storedSet,
        status: "logged",
      },
      weightUnit: "lbs",
    });

    const { app, servicesFor } = testApp({ services });

    const response = await send(
      app,
      "PATCH",
      `/v1/workout-session-sets/${SET_ID}`,
      { reps_completed: 8, weight_completed: 82.5 }
    );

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

    const response = await send(
      app,
      "PATCH",
      `/v1/workout-session-sets/${SET_ID}`,
      { reps_completed: reps, weight_completed: weight }
    );

    expect(response.status).toBe(200);
    expect(calls).toStrictEqual([
      { repsCompleted: reps, setId: SET_ID, weightCompleted: weight },
    ]);
  });

  it("answers 409 session_finished for a set of a finished Workout Session, unreported", async () => {
    const { services } = recording("logSet", {
      value: {
        finishedAt: "2026-10-01T11:00:00+00:00",
        sessionId: SESSION_ID,
        status: "session_finished",
      },
      weightUnit: "kg",
    });

    const { app, reported } = testApp({ services });

    const response = await send(
      app,
      "PATCH",
      `/v1/workout-session-sets/${SET_ID}`,
      { reps_completed: 8, weight_completed: 80 }
    );

    expect(response.status).toBe(409);
    const responseBody = await response.json();
    expect(responseBody.error.code).toBe("session_finished");
    expect(reported).toStrictEqual([]);
  });

  it("answers 404 not_found for a set the User doesn't have, unreported", async () => {
    const { services } = recording("logSet", {
      value: { status: "not_found" },
      weightUnit: "kg",
    });

    const { app, reported } = testApp({ services });

    const response = await send(
      app,
      "PATCH",
      `/v1/workout-session-sets/${SET_ID}`,
      { reps_completed: 8, weight_completed: 80 }
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toStrictEqual({
      error: { code: "not_found", message: "Workout Session set not found" },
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

    const response = await send(
      app,
      "PATCH",
      `/v1/workout-session-sets/${SET_ID}`,
      body
    );

    expect(response.status).toBe(400);
    const responseBody = await response.json();
    expect(responseBody.error.code).toBe("invalid_request");
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 invalid_request for a set id that isn't a uuid, unreported", async () => {
    const { app, reported } = testApp();

    const response = await send(app, "PATCH", "/v1/workout-session-sets/nope", {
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

    const response = await send(
      app,
      "PATCH",
      `/v1/workout-session-sets/${SET_ID}`,
      undefined,
      { "content-type": "text/plain" }
    );

    expect(response.status).toBe(415);
    expect(reported).toStrictEqual([]);
  });
});

describe("dELETE /v1/workout-session-sets/:id", () => {
  const path = `/v1/workout-session-sets/${SET_ID}`;

  it("answers 204 with no body when it removes the set", async () => {
    const { calls, services } = recording("removeSetFromWorkoutSession", {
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
    const { services } = recording("removeSetFromWorkoutSession", {
      status: "not_found",
    });

    const { app, reported } = testApp({ services });

    const response = await send(app, "DELETE", path);

    expect(response.status).toBe(204);
    await expect(response.text()).resolves.toBe("");
    expect(reported).toStrictEqual([]);
  });

  it("answers 409 session_finished for a set of a finished Workout Session, unreported", async () => {
    const { services } = recording("removeSetFromWorkoutSession", {
      finishedAt: "2026-10-01T11:00:00+00:00",
      sessionId: SESSION_ID,
      status: "session_finished",
    });

    const { app, reported } = testApp({ services });

    const response = await send(app, "DELETE", path);

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toStrictEqual({
      error: {
        code: "session_finished",
        message: `Workout Session ${SESSION_ID} was finished at 2026-10-01T11:00:00+00:00; it can no longer be changed`,
      },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 invalid_request for an id that isn't a uuid, unreported", async () => {
    const { app, reported } = testApp({ services: fakeServices({}) });

    const response = await send(app, "DELETE", "/v1/workout-session-sets/nope");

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

describe("pUT /v1/workout-session-sets/:id/note", () => {
  const NOTE = "Left shoulder clicked on rep 6";

  const noted: WorkoutSessionSet = {
    ...set,
    logged_at: "2026-10-01T10:05:00+00:00",
    note: NOTE,
    reps_completed: 8,
    weight_completed: 82.5,
  };

  const path = `/v1/workout-session-sets/${SET_ID}/note`;

  it("saves the note and answers the set with it and its weight unit", async () => {
    const { calls, services } = recording("setWorkoutSessionSetNote", {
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
    const { services } = recording("setWorkoutSessionSetNote", {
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
    const { calls, services } = recording("setWorkoutSessionSetNote", {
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
    const { services } = recording("setWorkoutSessionSetNote", {
      value: { set: noted, status: "saved" },
      weightUnit: "kg",
    });

    const { app } = testApp({ services });

    const atLimit = `  ${"💪".repeat(MAX_NOTE_LENGTH)}  `;

    const response = await send(app, "PUT", path, { note: atLimit });

    expect(response.status).toBe(200);
  });

  it("answers 404 not_found for a set the User doesn't have, unreported", async () => {
    const { services } = recording("setWorkoutSessionSetNote", {
      value: { status: "not_found" },
      weightUnit: "kg",
    });

    const { app, reported } = testApp({ services });

    const response = await send(app, "PUT", path, { note: NOTE });

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toStrictEqual({
      error: { code: "not_found", message: "Workout Session set not found" },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 409 set_not_logged for a set with no reps logged, unreported", async () => {
    const { services } = recording("setWorkoutSessionSetNote", {
      value: { status: "not_logged" },
      weightUnit: "kg",
    });

    const { app, reported } = testApp({ services });

    const response = await send(app, "PUT", path, { note: NOTE });

    expect(response.status).toBe(409);
    const answer = await response.json();
    expect(answer.error.code).toBe("set_not_logged");
    expect(JSON.stringify(answer)).not.toContain("shoulder");
    expect(reported).toStrictEqual([]);
  });

  it("answers a reported 500 when the service answers a conflict it can't have", async () => {
    const { services } = recording("setWorkoutSessionSetNote", {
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

    const response = await send(
      app,
      "PUT",
      "/v1/workout-session-sets/nope/note",
      {
        note: NOTE,
      }
    );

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

describe("pOST /v1/workout-sessions/:id/exercises", () => {
  const path = `/v1/workout-sessions/${SESSION_ID}/exercises`;

  const added = {
    exercise_slug: "barbell-back-squat",
    id: "4f5a6b7c-8d9e-4f0a-9b1c-2d3e4f5a6b7c",
    order: 4,
    sets: [],
  };

  it("appends the Exercise and answers 201 with it, its sets and the weight unit", async () => {
    const storedExercise = { ...added, workout_session_id: SESSION_ID };

    const { calls, services } = recording("addExerciseToWorkoutSession", {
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
      { exerciseSlug: "barbell-back-squat", sessionId: SESSION_ID },
    ]);
    expect(servicesFor).toStrictEqual(["user_alice"]);
  });

  it("answers 404 not_found for a Workout Session the User doesn't have, unreported", async () => {
    const { services } = recording("addExerciseToWorkoutSession", {
      value: { status: "not_found" },
      weightUnit: "kg",
    });

    const { app, reported } = testApp({ services });

    const response = await send(app, "POST", path, {
      exercise_slug: "barbell-back-squat",
    });

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toStrictEqual({
      error: { code: "not_found", message: "Workout Session not found" },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 409 session_finished for a finished Workout Session, unreported", async () => {
    const { services } = recording("addExerciseToWorkoutSession", {
      value: {
        finishedAt: "2026-10-01T11:00:00+00:00",
        status: "session_finished",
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
        code: "session_finished",
        message: `Workout Session ${SESSION_ID} was finished at 2026-10-01T11:00:00+00:00; it can no longer be changed`,
      },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 unknown_exercises naming the slug, before any service call, unreported", async () => {
    // addExerciseToWorkoutSession isn't faked: calling it would fail the request with a 500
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

  it("stores an old slug the new Library's map still resolves, as sent", async () => {
    const { calls, services } = recording("addExerciseToWorkoutSession", {
      value: {
        exercise: {
          ...added,
          exercise_slug: "bench-press",
        },
        status: "added",
      },
      weightUnit: "lbs",
    });

    const { app, reported } = testApp({ services });

    const response = await send(app, "POST", path, {
      exercise_slug: "bench-press",
    });

    expect(response.status).toBe(201);
    expect(calls).toStrictEqual([
      { exerciseSlug: "bench-press", sessionId: SESSION_ID },
    ]);
    expect(reported).toStrictEqual([]);
  });

  it("never asks the Legacy Library's index, so its outage changes nothing", async () => {
    const { calls, services } = recording("addExerciseToWorkoutSession", {
      value: {
        exercise: {
          ...added,
          exercise_slug: "bench-press",
        },
        status: "added",
      },
      weightUnit: "lbs",
    });

    const { app, libraryIndex, reported } = testApp({
      indexLoads: "fail",
      services,
    });

    const response = await send(app, "POST", path, {
      exercise_slug: "bench-press",
    });

    expect(response.status).toBe(201);
    expect(calls).toHaveLength(1);
    expect(libraryIndex.state.loads).toBe(0);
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

  it("answers 400 invalid_request for a Workout Session id that isn't a uuid, unreported", async () => {
    const { app, reported } = testApp({ services: fakeServices({}) });

    const response = await send(
      app,
      "POST",
      "/v1/workout-sessions/nope/exercises",
      {
        exercise_slug: "barbell-back-squat",
      }
    );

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
});

const SESSION_EXERCISE_ID = exercise.id;

describe("dELETE /v1/workout-session-exercises/:id", () => {
  const path = `/v1/workout-session-exercises/${SESSION_EXERCISE_ID}`;

  it("answers 204 with no body when it removes the Exercise", async () => {
    const { calls, services } = recording("removeExerciseFromWorkoutSession", {
      status: "removed",
    });

    const { app, servicesFor } = testApp({ services });

    const response = await send(app, "DELETE", path);

    expect(response.status).toBe(204);
    await expect(response.text()).resolves.toBe("");
    expect(calls).toStrictEqual([SESSION_EXERCISE_ID]);
    expect(servicesFor).toStrictEqual(["user_alice"]);
  });

  it("answers 204 too when nothing of the User's matched (a repeat, or another User's id), unreported", async () => {
    const { services } = recording("removeExerciseFromWorkoutSession", {
      status: "not_found",
    });

    const { app, reported } = testApp({ services });

    const response = await send(app, "DELETE", path);

    expect(response.status).toBe(204);
    expect(reported).toStrictEqual([]);
  });

  it("answers 409 session_finished for an Exercise of a finished Workout Session, unreported", async () => {
    const { services } = recording("removeExerciseFromWorkoutSession", {
      finishedAt: "2026-10-01T11:00:00+00:00",
      sessionId: SESSION_ID,
      status: "session_finished",
    });

    const { app, reported } = testApp({ services });

    const response = await send(app, "DELETE", path);

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toStrictEqual({
      error: {
        code: "session_finished",
        message: `Workout Session ${SESSION_ID} was finished at 2026-10-01T11:00:00+00:00; it can no longer be changed`,
      },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 invalid_request for an id that isn't a uuid, unreported", async () => {
    const { app, reported } = testApp({ services: fakeServices({}) });

    const response = await send(
      app,
      "DELETE",
      "/v1/workout-session-exercises/nope"
    );

    expect(response.status).toBe(400);
    const responseBody = await response.json();
    expect(responseBody.error.code).toBe("invalid_request");
    expect(reported).toStrictEqual([]);
  });
});

describe("pUT /v1/workout-session-exercises/:id", () => {
  const path = `/v1/workout-session-exercises/${SESSION_EXERCISE_ID}`;

  const replaced = {
    ...exercise,
    exercise_slug: "barbell-back-squat",
    sets: [{ ...set, reps_recommended: 0, weight_recommended: 0 }],
  };

  it("replaces the Exercise and answers 200 with it, its sets and the weight unit", async () => {
    const { calls, services } = recording("replaceExerciseInWorkoutSession", {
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
        sessionExerciseId: SESSION_EXERCISE_ID,
      },
    ]);
    expect(servicesFor).toStrictEqual(["user_alice"]);
  });

  it("answers 404 not_found for a Workout Session Exercise the User doesn't have, unreported", async () => {
    const { services } = recording("replaceExerciseInWorkoutSession", {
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
        message: "Workout Session Exercise not found",
      },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 409 session_finished for a finished Workout Session, unreported", async () => {
    const { services } = recording("replaceExerciseInWorkoutSession", {
      value: {
        finishedAt: "2026-10-01T11:00:00+00:00",
        sessionId: SESSION_ID,
        status: "session_finished",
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
        code: "session_finished",
        message: `Workout Session ${SESSION_ID} was finished at 2026-10-01T11:00:00+00:00; it can no longer be changed`,
      },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 unknown_exercises naming the slug, before any service call, unreported", async () => {
    // replaceExerciseInWorkoutSession isn't faked: calling it would fail the request with a 500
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

  it("stores an old slug the new Library's map still resolves, as sent", async () => {
    const { calls, services } = recording("replaceExerciseInWorkoutSession", {
      value: {
        exercise: { ...replaced, exercise_slug: "bench-press" },
        status: "replaced",
      },
      weightUnit: "lbs",
    });

    const { app, reported } = testApp({ services });

    const response = await send(app, "PUT", path, {
      exercise_slug: "bench-press",
    });

    expect(response.status).toBe(200);
    expect(calls).toStrictEqual([
      { exerciseSlug: "bench-press", sessionExerciseId: SESSION_EXERCISE_ID },
    ]);
    expect(reported).toStrictEqual([]);
  });

  it("never asks the Legacy Library's index, so its outage changes nothing", async () => {
    const { calls, services } = recording("replaceExerciseInWorkoutSession", {
      value: {
        exercise: { ...replaced, exercise_slug: "bench-press" },
        status: "replaced",
      },
      weightUnit: "lbs",
    });

    const { app, libraryIndex, reported } = testApp({
      indexLoads: "fail",
      services,
    });

    const response = await send(app, "PUT", path, {
      exercise_slug: "bench-press",
    });

    expect(response.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(libraryIndex.state.loads).toBe(0);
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

    const response = await send(
      app,
      "PUT",
      "/v1/workout-session-exercises/nope",
      { exercise_slug: "barbell-back-squat" }
    );

    expect(response.status).toBe(400);
    const responseBody = await response.json();
    expect(responseBody.error.code).toBe("invalid_request");
    expect(reported).toStrictEqual([]);
  });
});

describe("pOST /v1/workout-session-exercises/:id/sets", () => {
  const path = `/v1/workout-session-exercises/${SESSION_EXERCISE_ID}/sets`;

  const added: WorkoutSessionSet = {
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
    const { calls, services } = recording("addSetToWorkoutSessionExercise", {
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
        sessionExerciseId: SESSION_EXERCISE_ID,
        weightCompleted: 82.5,
      },
    ]);
    expect(servicesFor).toStrictEqual(["user_alice"]);
  });

  it.each([
    ["0 reps and 0 weight (bodyweight)", 0, 0],
    ["the limits themselves", MAX_REPS, MAX_WEIGHT],
  ])("accepts %s", async (_, reps, weight) => {
    const { calls, services } = recording("addSetToWorkoutSessionExercise", {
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
        sessionExerciseId: SESSION_EXERCISE_ID,
        weightCompleted: weight,
      },
    ]);
  });

  it("answers 404 not_found for a Workout Session Exercise the User doesn't have, unreported", async () => {
    const { services } = recording("addSetToWorkoutSessionExercise", {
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
        message: "Workout Session Exercise not found",
      },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 409 session_finished for a finished Workout Session, unreported", async () => {
    const { services } = recording("addSetToWorkoutSessionExercise", {
      value: {
        finishedAt: "2026-10-01T11:00:00+00:00",
        sessionId: SESSION_ID,
        status: "session_finished",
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
        code: "session_finished",
        message: `Workout Session ${SESSION_ID} was finished at 2026-10-01T11:00:00+00:00; it can no longer be changed`,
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
    ["weight with 3 decimals", { reps_completed: 8, weight_completed: 80.125 }],
    ["no weight", { reps_completed: 8 }],
    [
      "targets",
      { reps_completed: 8, reps_recommended: 8, weight_completed: 80 },
    ],
  ])(
    "answers 400 invalid_request for %s, before any service call, unreported",
    async (_, body) => {
      // addSetToWorkoutSessionExercise isn't faked: calling it would fail the request with a 500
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

    const response = await send(
      app,
      "POST",
      "/v1/workout-session-exercises/nope/sets",
      { reps_completed: 8, weight_completed: 80 }
    );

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
});
