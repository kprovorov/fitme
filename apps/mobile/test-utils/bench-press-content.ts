import type { LibrarySnapshot } from "~/capture/server/scene";
/**
 * A made-up sample of the bench press Scene's content
 * (`capture/server/scenes/bench-press.ts`), shaped as
 * `scripts/marketing-content.mjs` builds it: a Plan of one Routine, its last
 * finished session (the bench press at 80 kg for 8, 8, 7 and 6 reps) and the
 * open one with the first of four 82.5 kg × 8 sets logged. Every name and id
 * is made up; only the slugs are the Library's.
 */
import type { BenchPressContent } from "~/capture/server/scenes/bench-press";

import { fakeExercise } from "./fake-exercises";

export const BENCH_SLUG = "barbell-bench-press";
const ROW_SLUG = "example-row";

const PLAN_ID = "plan-upper-lower";
const ROUTINE_ID = "routine-upper-a";
export const OPEN_SESSION_ID = "session-open";
export const BENCH_ENTRY_ID = "session-open-bench";

/** The Library objects' path, where the clips are. */
const OBJECT = "/storage/v1/object/public/library";

const CLIP_OID = "c".repeat(64);
export const BENCH_CLIP = `${OBJECT}/${BENCH_SLUG}/${CLIP_OID}.mp4`;

/** The Exercises of the sample Plan, in English and Ukrainian. */
export const benchPressExercises = () => [
  fakeExercise(BENCH_SLUG, {
    equipment: ["barbell", "bench"],
    muscle_groups: ["chest", "triceps"],
    name: "Example Bench",
    translations: {
      uk: { name: "Приклад жиму", short_description: "Опис жиму" },
    },
    video: { extension: "mp4", oid: CLIP_OID },
  }),
  fakeExercise(ROW_SLUG, {
    muscle_groups: ["back"],
    name: "Example Row",
    translations: { uk: { name: "Приклад тяги" } },
  }),
];

/** A snapshot of `exercises`, holding every clip but those `missing` names. */
export const benchPressSnapshot = (
  exercises = benchPressExercises(),
  missing: readonly string[] = []
): LibrarySnapshot => ({
  bundle: { exercises, version: 2 },
  lookup: (pathname) =>
    pathname.startsWith(OBJECT) && !missing.includes(pathname)
      ? { contentType: "video/mp4", file: pathname, size: 4 }
      : null,
  manifest: {},
});

const BENCH_TARGET = { reps: 8, rest: 120, weight: 82.5 };
const ROW_TARGET = { reps: 8, rest: 90, weight: 70 };

const planSets = (
  prefix: string,
  count: number,
  target: { reps: number; rest: number; weight: number }
) =>
  Array.from({ length: count }, (_, index) => ({
    id: `${prefix}-s${index + 1}`,
    order: index + 1,
    reps_recommended: target.reps,
    rest_recommended: target.rest,
    weight_recommended: target.weight,
  }));

/** Sets of a session, `logged[n]` the reps and weight of the n-th, if any. */
const sessionSets = (
  prefix: string,
  target: { reps: number; rest: number; weight: number },
  logged: readonly ({ reps: number; weight: number } | null)[]
) =>
  logged.map((set, index) => ({
    id: `${prefix}-s${index + 1}`,
    logged_at: set ? "2026-12-14T09:30:00.000Z" : null,
    note: null,
    order: index + 1,
    reps_completed: set?.reps ?? null,
    reps_recommended: target.reps,
    rest_recommended: target.rest,
    weight_completed: set?.weight ?? null,
    weight_recommended: target.weight,
  }));

const LAST_BENCH = [8, 8, 7, 6].map((reps) => ({ reps, weight: 80 }));
const LAST_ROW = [8, 8, 8].map((reps) => ({ reps, weight: 70 }));

const previousOf = (sets: readonly { reps: number; weight: number }[]) =>
  sets.map(({ reps, weight }, index) => ({
    number: index + 1,
    reps_completed: reps,
    weight_completed: weight,
  }));

const loggedSet = (number: number) => ({ number, reps: 8, weight: 82.5 });

/** The sample content, metric, with the email made up too. */
export const benchPressContent = (): BenchPressContent => ({
  athlete: {
    email: "athlete@example.com",
    first_name: "Sam",
    last_name: "Capture",
  },
  capturedAt: "2026-12-14T09:41:00.000Z",
  folder: "en-US",
  plan: {
    description: null,
    experience_level: "intermediate",
    frequency: 4,
    goal: "muscle-gain",
    id: PLAN_ID,
    is_active: true,
    name: "Example Split",
    place: "gym",
    routines: [
      {
        exercises: [
          {
            exercise_slug: BENCH_SLUG,
            id: "plan-bench",
            order: 1,
            sets: planSets("plan-bench", 4, BENCH_TARGET),
          },
          {
            exercise_slug: ROW_SLUG,
            id: "plan-row",
            order: 2,
            sets: planSets("plan-row", 3, ROW_TARGET),
          },
        ],
        id: ROUTINE_ID,
        name: "Example Upper",
        order: 1,
      },
    ],
    workout_duration: 60,
  },
  profile: {
    age: 32,
    gender: "male",
    height: 180,
    measurement_system: "metric",
    weight: 82,
  },
  workoutSessionExercise: {
    exerciseSlug: BENCH_SLUG,
    expected: {
      currentSet: 3,
      inactiveSets: [4],
      loggedSets: [loggedSet(1), loggedSet(2)],
      rest: { durationSeconds: 120, remainingSeconds: 84 },
    },
    id: BENCH_ENTRY_ID,
    logs: [loggedSet(2)],
    routineId: ROUTINE_ID,
    starting: { loggedSets: [loggedSet(1)] },
    workoutSessionId: OPEN_SESSION_ID,
  },
  workoutSessions: [
    {
      exercises: [
        {
          exercise_slug: BENCH_SLUG,
          id: "session-last-bench",
          order: 1,
          previous_sets: [],
          sets: sessionSets("session-last-bench", BENCH_TARGET, LAST_BENCH),
        },
        {
          exercise_slug: ROW_SLUG,
          id: "session-last-row",
          order: 2,
          previous_sets: [],
          sets: sessionSets("session-last-row", ROW_TARGET, LAST_ROW),
        },
      ],
      finished_at: "2026-12-10T09:03:00.000Z",
      id: "session-last",
      plan: { id: PLAN_ID },
      routine: { id: ROUTINE_ID, name: "Example Upper" },
      started_at: "2026-12-10T08:05:00.000Z",
      weight_unit: "kg",
    },
    {
      exercises: [
        {
          exercise_slug: BENCH_SLUG,
          id: BENCH_ENTRY_ID,
          order: 1,
          previous_sets: previousOf(LAST_BENCH),
          sets: sessionSets(BENCH_ENTRY_ID, BENCH_TARGET, [
            { reps: 8, weight: 82.5 },
            null,
            null,
            null,
          ]),
        },
        {
          exercise_slug: ROW_SLUG,
          id: "session-open-row",
          order: 2,
          previous_sets: previousOf(LAST_ROW),
          sets: sessionSets("session-open-row", ROW_TARGET, [null, null, null]),
        },
      ],
      finished_at: null,
      id: OPEN_SESSION_ID,
      plan: { id: PLAN_ID },
      routine: { id: ROUTINE_ID, name: "Example Upper" },
      started_at: "2026-12-14T09:27:00.000Z",
      weight_unit: "kg",
    },
  ],
});
