import { randomUUID } from "node:crypto";

import {
  asUser,
  plans,
  profiles,
  withService,
  workoutExerciseSets,
  workoutExercises,
  workoutSessionExerciseSets,
  workoutSessionExercises,
  workoutSessions,
  workouts,
} from "@fitme/db";
import { asc, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { applyPlanUpdate, previewPlanUpdate } from "../src/plan-update";
import type { PlanUpdate, PlanUpdateOptions } from "../src/plan-update";
import { deleteTestUsers } from "./delete-test-users";

/**
 * The Plan Update service on a local Supabase stack via the Supavisor pooler
 * as the fitme login. Each case seeds a Workout Session, runs it through
 * preview, apply, then preview and apply again, and checks each answer and
 * the Workout's rows after it. The cases and expected values are those of the
 * dropped `workout_session_plan_changes` RPC's pgTAP suite, which the service
 * ported (FIT-339). Made-up Clerk-style User ids, unique per run.
 */

const runId = randomUUID().replaceAll("-", "").slice(0, 12);

/** Has a Profile in us units, so weights are in lbs. */
const owner = `user_svcPlanUpdateOwner${runId}`;

/** Has no Profile. */
const unprofiled = `user_svcPlanUpdateNoProfile${runId}`;
const intruder = `user_svcPlanUpdateIntruder${runId}`;

interface PlanSet {
  /** Defaults to the position from 1. */
  order?: number;
  reps: number;
  rest: number;
  weight: number;
}

interface SessionSet {
  /** Defaults to the position from 1. */
  order?: number;
  /** `reps_recommended`: a number when copied from the Plan (0 once replaced), absent when added. */
  recommended?: number;
  reps?: number;
  weight?: number;
}

interface Fixture {
  applied?: boolean;
  finished?: boolean;
  planDeleted?: boolean;
  /** Workout Exercises; `order` defaults to the position from 1. */
  planExercises: { order?: number; sets: PlanSet[]; slug: string }[];
  /** Workout Session Exercises; `order` defaults to the position from 1. */
  sessionExercises: { order?: number; sets: SessionSet[]; slug: string }[];
  userId?: string;
  /** The Workout Session's Workout was deleted. */
  workoutGone?: boolean;
}

interface Seeded {
  planId: string;
  sessionId: string;
  workoutId: string;
}

const times = <T>(n: number, make: (i: number) => T) =>
  Array.from({ length: n }, (_, i) => make(i + 1));

/** Keep dependent writes and reads ordered on a single transaction. */
const inSequence = async <T>(
  values: Iterable<T>,
  visit: (value: T) => Promise<void>
) => {
  const iterator = values[Symbol.iterator]();

  const visitNext = async (): Promise<void> => {
    const entry = iterator.next();

    if (entry.done === true) {
      return;
    }

    await visit(entry.value);
    await visitNext();
  };

  await visitNext();
};

const seed = async (fixture: Fixture): Promise<Seeded> =>
  await withService(async (tx) => {
    const userId = fixture.userId ?? owner;

    const [plan] = await tx
      .insert(plans)
      .values({
        deletedAt: fixture.planDeleted === true ? "2026-10-01T00:00:00Z" : null,
        frequency: 3,
        goal: "strength",
        name: "PPL",
        place: "gym",
        userId,
      })
      .returning({ id: plans.id });

    const [workout] = await tx
      .insert(workouts)
      .values({ description: "", name: "Push Day", order: 1, planId: plan.id })
      .returning({ id: workouts.id });

    await inSequence(
      fixture.planExercises.entries(),
      async ([index, exercise]) => {
        const [row] = await tx
          .insert(workoutExercises)
          .values({
            exerciseSlug: exercise.slug,
            order: exercise.order ?? index + 1,
            workoutId: workout.id,
          })
          .returning({ id: workoutExercises.id });

        if (exercise.sets.length > 0) {
          await tx.insert(workoutExerciseSets).values(
            exercise.sets.map((set, setIndex) => ({
              order: set.order ?? setIndex + 1,
              repsRecommended: set.reps,
              restRecommended: set.rest,
              weightRecommended: String(set.weight),
              workoutExerciseId: row.id,
            }))
          );
        }
      }
    );

    const [session] = await tx
      .insert(workoutSessions)
      .values({
        finishedAt: (fixture.finished ?? true) ? "2026-10-20T11:00:00Z" : null,
        planChangesAppliedAt:
          fixture.applied === true ? "2026-10-20T11:01:00Z" : null,
        planId: plan.id,
        startedAt: "2026-10-20T10:00:00Z",
        userId,
        workoutId: fixture.workoutGone === true ? null : workout.id,
      })
      .returning({ id: workoutSessions.id });

    await inSequence(
      fixture.sessionExercises.entries(),
      async ([index, exercise]) => {
        const [row] = await tx
          .insert(workoutSessionExercises)
          .values({
            exerciseSlug: exercise.slug,
            order: exercise.order ?? index + 1,
            workoutSessionId: session.id,
          })
          .returning({ id: workoutSessionExercises.id });

        if (exercise.sets.length > 0) {
          await tx.insert(workoutSessionExerciseSets).values(
            exercise.sets.map((set, setIndex) => ({
              order: set.order ?? setIndex + 1,
              repsCompleted: set.reps ?? null,
              repsRecommended: set.recommended ?? null,
              weightCompleted:
                set.weight === undefined ? null : String(set.weight),
              workoutSessionExerciseId: row.id,
            }))
          );
        }
      }
    );

    return { planId: plan.id, sessionId: session.id, workoutId: workout.id };
  });

const viaService = async (
  sessionId: string,
  apply: boolean,
  userId = owner,
  options?: PlanUpdateOptions
) =>
  await asUser(
    userId,
    async (tx) =>
      await (apply ? applyPlanUpdate : previewPlanUpdate)(
        tx,
        userId,
        sessionId,
        options
      )
  );

/** A seeded Workout's Workout Exercise ids, by `order`. */
const exerciseIdsOf = async (seeded: Seeded) =>
  await withService(async (tx) => {
    const rows = await tx
      .select({ id: workoutExercises.id, order: workoutExercises.order })
      .from(workoutExercises)
      .where(eq(workoutExercises.workoutId, seeded.workoutId));

    return new Map(rows.map(({ id, order }) => [order, id]));
  });

/** A seeded Workout's rows and whether its Workout Session is stamped. */
const rowsOf = async (seeded: Seeded) =>
  await withService(async (tx) => {
    const exercises = await tx
      .select({
        id: workoutExercises.id,
        order: workoutExercises.order,
        slug: workoutExercises.exerciseSlug,
      })
      .from(workoutExercises)
      .where(eq(workoutExercises.workoutId, seeded.workoutId))
      // A repeated order sorts by slug
      .orderBy(asc(workoutExercises.order), asc(workoutExercises.exerciseSlug));

    const sets =
      exercises.length === 0
        ? []
        : await tx
            .select({
              exerciseId: workoutExerciseSets.workoutExerciseId,
              order: workoutExerciseSets.order,
              reps: workoutExerciseSets.repsRecommended,
              rest: workoutExerciseSets.restRecommended,
              weight: workoutExerciseSets.weightRecommended,
            })
            .from(workoutExerciseSets)
            .where(
              inArray(
                workoutExerciseSets.workoutExerciseId,
                exercises.map((exercise) => exercise.id)
              )
            )
            .orderBy(asc(workoutExerciseSets.order));

    const [session] = await tx
      .select({ appliedAt: workoutSessions.planChangesAppliedAt })
      .from(workoutSessions)
      .where(eq(workoutSessions.id, seeded.sessionId));

    return {
      applied: session.appliedAt !== null,
      exercises: exercises.map((exercise) => ({
        order: exercise.order,
        sets: sets
          .filter((set) => set.exerciseId === exercise.id)
          .map(({ order, reps, rest, weight }) => ({
            order,
            reps,
            rest,
            weight: Number(weight),
          })),
        slug: exercise.slug,
      })),
    };
  });

/**
 * Runs `fixture` through preview, apply, preview and apply: each step's
 * answer, the rows before the first and the rows after each, and the
 * Workout Exercise ids before.
 */
const run = async (fixture: Fixture, options?: PlanUpdateOptions) =>
  await runSeeded(await seed(fixture), options, fixture.userId);

/** `run` over a Workout Session already seeded. */
const runSeeded = async (
  seeded: Seeded,
  options?: PlanUpdateOptions,
  userId?: string
) => {
  const before = await rowsOf(seeded);
  const idsBefore = await exerciseIdsOf(seeded);
  const answers: PlanUpdate[] = [];
  const rows: Awaited<ReturnType<typeof rowsOf>>[] = [];

  await inSequence([false, true, false, true], async (apply) => {
    const answer = await viaService(seeded.sessionId, apply, userId, options);

    if (answer === null) {
      throw new Error("Expected a Plan Update for the seeded Workout Session");
    }

    answers.push(answer);
    rows.push(await rowsOf(seeded));
  });

  return { answers, before, idsBefore, rows, seeded };
};

/** A Plan set's row as `rowsOf` reads it. */
const planSet = (
  order: number,
  reps: number,
  weight: number,
  rest: number
) => ({
  order,
  reps,
  rest,
  weight,
});

const logged = (reps: number, weight?: number): SessionSet => ({
  reps,
  weight,
});

/** Every change kind. */
const main: Fixture = {
  planExercises: [
    {
      sets: [
        { reps: 8, rest: 120, weight: 60 },
        { reps: 8, rest: 120, weight: 60 },
        { reps: 8, rest: 150, weight: 60 },
      ],
      slug: "test-bench-press",
    },
    {
      sets: [
        { reps: 5, rest: 180, weight: 100 },
        { reps: 5, rest: 200, weight: 100 },
      ],
      slug: "test-squat",
    },
    { sets: [{ reps: 12, rest: 90, weight: 0 }], slug: "test-dips" },
    { sets: [{ reps: 10, rest: 60, weight: 40 }], slug: "test-bench-press" },
  ],
  sessionExercises: [
    // Slot 1 replaced: 3 copied sets (2 logged), 1 added unlogged
    {
      order: 1,
      sets: [
        { recommended: 0, reps: 8, weight: 30 },
        { recommended: 0, reps: 6, weight: 32.5 },
        { recommended: 0 },
        {},
      ],
      slug: "test-dumbbell-press",
    },
    // Slot 2: copied sets logged off target and unlogged, 3 added (one
    // logged without a weight, one unlogged), never offered
    {
      order: 2,
      sets: [
        { recommended: 5, reps: 6, weight: 105 },
        { recommended: 5 },
        logged(5, 100),
        logged(3),
        {},
      ],
      slug: "test-squat",
    },
    // Slot 3 (Dips) removed; slot 4 with an added set, never offered
    {
      order: 4,
      sets: [{ recommended: 10, reps: 10, weight: 40 }, logged(10, 45)],
      slug: "test-bench-press",
    },
    // Slot 5 added, 2 of 3 logged; slot 6 added, never logged
    {
      order: 5,
      sets: [logged(12, 15), {}, logged(12, 17.5)],
      slug: "test-cable-fly",
    },
    { order: 6, sets: [{}], slug: "test-leg-press" },
  ],
};

/** What `main` offers. */
const mainChanges: PlanUpdate["changes"] = [
  {
    exercise_slug: "test-dumbbell-press",
    kind: "replace_exercise",
    replaced_exercise_slug: "test-bench-press",
    sets: [
      { reps: 8, weight: 30 },
      { reps: 6, weight: 32.5 },
      { reps: 6, weight: 32.5 },
      { reps: 6, weight: 32.5 },
    ],
  },
  { exercise_slug: "test-dips", kind: "remove_exercise" },
  {
    exercise_slug: "test-cable-fly",
    kind: "add_exercise",
    sets: [
      { reps: 12, weight: 15 },
      { reps: 12, weight: 17.5 },
    ],
  },
];

/** `main`'s Workout once applied: the Squat and the Bench Press keep their sets. */
const mainAppliedRows = {
  applied: true,
  exercises: [
    {
      order: 1,
      sets: [
        planSet(1, 8, 30, 120),
        planSet(2, 6, 32.5, 120),
        planSet(3, 6, 32.5, 150),
        planSet(4, 6, 32.5, 150),
      ],
      slug: "test-dumbbell-press",
    },
    {
      order: 2,
      sets: [planSet(1, 5, 100, 180), planSet(2, 5, 100, 200)],
      slug: "test-squat",
    },
    {
      order: 3,
      sets: [planSet(1, 10, 40, 60)],
      slug: "test-bench-press",
    },
    {
      order: 4,
      sets: [planSet(1, 12, 15, 90), planSet(2, 12, 17.5, 90)],
      slug: "test-cable-fly",
    },
  ],
};

/** A Squat whose three sets differ, so a test sees which one went. */
const squatSets: PlanSet[] = [
  { reps: 10, rest: 60, weight: 40 },
  { reps: 8, rest: 90, weight: 50.5 },
  { reps: 6, rest: 120, weight: 60 },
];

/** A logged Workout Session set copied from the Plan set at `order`. */
const copied = (order: number, recommended = 5): SessionSet => ({
  order,
  recommended,
  reps: 5,
  weight: 45,
});

/** A logged Workout Session set added at `order`. */
const added = (order: number, reps: number): SessionSet => ({
  order,
  reps,
  weight: 70,
});

interface SetCase {
  name: string;
  planSets?: PlanSet[];
  sets: SessionSet[];
}

const squatSession = ({
  planSets = squatSets,
  sets,
}: Pick<SetCase, "planSets" | "sets">): Fixture => ({
  planExercises: [{ sets: planSets, slug: "test-squat" }],
  sessionExercises: [{ sets, slug: "test-squat" }],
});

const twenty = times(20, () => ({ reps: 5, rest: 180, weight: 100 }));

/** Set changes on an Exercise that stays, none of which is offered. */
const setCases: SetCase[] = [
  { name: "the first set removed", sets: [copied(2), copied(3)] },
  { name: "a middle set removed", sets: [copied(1), copied(3)] },
  { name: "the last set removed", sets: [copied(1), copied(2)] },
  { name: "two sets removed", sets: [copied(2)] },
  {
    name: "a set skipped, unlogged",
    sets: [{ order: 1, recommended: 5 }, copied(2), copied(3)],
  },
  {
    name: "a set added",
    sets: [copied(1), copied(2), copied(3), added(4, 4)],
  },
  {
    name: "two sets added",
    sets: [copied(1), copied(2), copied(3), added(4, 4), added(5, 3)],
  },
  {
    name: "an added set never logged",
    sets: [copied(1), copied(2), copied(3), { order: 4 }],
  },
  {
    name: "one set removed and two added",
    sets: [copied(2), copied(3), added(4, 4), added(5, 3)],
  },
  {
    name: "two sets removed and one added",
    sets: [copied(3), added(4, 4)],
  },
  {
    name: "a set removed after replacing and switching back",
    sets: [copied(2, 0), copied(3, 0)],
  },
  {
    name: "a set added after replacing and switching back",
    sets: [copied(1, 0), copied(2, 0), copied(3, 0), copied(4, 0)],
  },
  {
    name: "a repeated set order in the Workout Session",
    sets: [copied(1), copied(1)],
  },
  {
    name: "a set added past the 20 set cap",
    planSets: twenty,
    sets: [...times(20, (n) => copied(n)), added(21, 4)],
  },
];

/** Every set id of a seeded Workout, by Workout Exercise `order`. */
const setIdsOf = async (seeded: Seeded) =>
  await withService(async (tx) => {
    const rows = await tx
      .select({ id: workoutExerciseSets.id, order: workoutExercises.order })
      .from(workoutExerciseSets)
      .innerJoin(
        workoutExercises,
        eq(workoutExercises.id, workoutExerciseSets.workoutExerciseId)
      )
      .where(eq(workoutExercises.workoutId, seeded.workoutId))
      .orderBy(asc(workoutExercises.order), asc(workoutExerciseSets.order));

    const ids = new Map<number, string[]>();

    for (const { id, order } of rows) {
      ids.set(order, [...(ids.get(order) ?? []), id]);
    }

    return ids;
  });

describe("plan Update", () => {
  beforeAll(async () => {
    await withService((tx) =>
      tx.insert(profiles).values({
        age: 30,
        gender: "male",
        height: "70",
        measurementSystem: "us",
        userId: owner,
        weight: "180",
      })
    );
  });

  afterAll(async () => {
    await deleteTestUsers([owner, unprofiled, intruder]);
  });

  it("offers and applies every Exercise change, and no set change next to them", async () => {
    const seeded = await seed(main);
    const setIdsBefore = await setIdsOf(seeded);
    const { answers, before, idsBefore, rows } = await runSeeded(seeded);
    const [preview, applied, after, again] = answers;
    expect(preview).toStrictEqual({
      changes: mainChanges,
      plan: { id: seeded.planId, name: "PPL" },
      weight_unit: "lbs",
      workout: { cover: null, id: seeded.workoutId, name: "Push Day" },
    });
    expect(rows).toStrictEqual([
      before,
      mainAppliedRows,
      mainAppliedRows,
      mainAppliedRows,
    ]);

    expect(applied).toStrictEqual(preview);
    const idsAfter = await exerciseIdsOf(seeded);
    const setIdsAfter = await setIdsOf(seeded);
    expect({
      // The Squat (2) and the Bench Press (4, now 3) keep their sets' rows
      keptSets: [setIdsAfter.get(2), setIdsAfter.get(3)],
      // The replacement keeps its Workout Exercise row
      replaced: idsAfter.get(1),
    }).toStrictEqual({
      keptSets: [setIdsBefore.get(2), setIdsBefore.get(4)],
      replaced: idsBefore.get(1),
    });

    expect([after, again]).toStrictEqual([
      { ...preview, changes: [] },
      { ...preview, changes: [] },
    ]);
  });

  it("caps each Workout Exercise at 20 sets", async () => {
    const { answers, rows } = await run({
      planExercises: [
        {
          sets: times(19, () => ({ reps: 5, rest: 180, weight: 100 })),
          slug: "test-squat",
        },
        {
          sets: [{ reps: 8, rest: 120, weight: 60 }],
          slug: "test-bench-press",
        },
      ],
      sessionExercises: [
        {
          sets: [
            ...times(19, () => ({ recommended: 5, reps: 5, weight: 100 })),
            ...times(3, (n) => logged(4 + n, 100)),
          ],
          slug: "test-squat",
        },
        {
          sets: times(22, (n) => ({
            recommended: n === 1 ? 0 : undefined,
            reps: n,
            weight: 20,
          })),
          slug: "test-dumbbell-press",
        },
        { sets: times(21, (n) => logged(n, 10)), slug: "test-cable-fly" },
      ],
    });

    expect(
      answers[0].changes.map((change) => ({
        kind: change.kind,
        sets: "sets" in change ? change.sets.length : 0,
      }))
    ).toStrictEqual([
      { kind: "replace_exercise", sets: 20 },
      { kind: "add_exercise", sets: 20 },
    ]);
    // The Squat's 3 added sets aren't offered
    expect(
      rows[1].exercises.map((exercise) => exercise.sets.length)
    ).toStrictEqual([19, 20, 20]);
  });

  it("offers a replacement for the last Exercise deleted and another added", async () => {
    const { answers, idsBefore, rows, seeded } = await run({
      planExercises: [
        { sets: [{ reps: 5, rest: 180, weight: 100 }], slug: "test-squat" },
        {
          sets: [
            { reps: 12, rest: 75, weight: 0 },
            { reps: 12, rest: 75, weight: 0 },
          ],
          slug: "test-dips",
        },
      ],
      sessionExercises: [
        {
          sets: [{ recommended: 5, reps: 5, weight: 100 }],
          slug: "test-squat",
        },
        { sets: [logged(15, 20)], slug: "test-cable-fly" },
      ],
    });

    expect(answers[0].changes).toStrictEqual([
      {
        exercise_slug: "test-cable-fly",
        kind: "replace_exercise",
        replaced_exercise_slug: "test-dips",
        sets: [{ reps: 15, weight: 20 }],
      },
    ]);
    expect(rows[1].exercises).toStrictEqual([
      { order: 1, sets: [planSet(1, 5, 100, 180)], slug: "test-squat" },
      { order: 2, sets: [planSet(1, 15, 20, 75)], slug: "test-cable-fly" },
    ]);
    // The slot keeps its Workout Exercise row
    const idsAfter = await exerciseIdsOf(seeded);
    expect(idsAfter.get(2)).toBe(idsBefore.get(2));
  });

  it("offers nothing never logged or logged off target", async () => {
    const { answers, before, rows } = await run({
      planExercises: [
        {
          sets: [{ reps: 8, rest: 120, weight: 60 }],
          slug: "test-bench-press",
        },
        { sets: [{ reps: 5, rest: 180, weight: 100 }], slug: "test-squat" },
      ],
      sessionExercises: [
        { sets: [{ recommended: 0 }], slug: "test-dumbbell-press" },
        {
          sets: [{ recommended: 5, reps: 3, weight: 90 }, {}],
          slug: "test-squat",
        },
        { sets: [{}], slug: "test-cable-fly" },
      ],
    });

    expect(answers.map((answer) => answer.changes)).toStrictEqual(
      answers.map(() => [])
    );
    expect(rows.map((after) => after.exercises)).toStrictEqual(
      rows.map(() => before.exercises)
    );
  });

  it("offers nothing for an Exercise replaced and switched back, sets added or not", async () => {
    const { answers, before, rows } = await run({
      planExercises: [
        { sets: [{ reps: 5, rest: 180, weight: 100 }], slug: "test-squat" },
      ],
      sessionExercises: [
        {
          sets: [
            { recommended: 0, reps: 5, weight: 100 },
            { recommended: 0, reps: 4, weight: 100 },
            { recommended: 0 },
          ],
          slug: "test-squat",
        },
      ],
    });

    expect(answers.map((answer) => answer.changes)).toStrictEqual(
      answers.map(() => [])
    );
    expect(rows.map((after) => after.exercises)).toStrictEqual(
      rows.map(() => before.exercises)
    );
  });

  it.each([
    ["an open Workout Session", { ...main, finished: false }],
    ["an already applied one", { ...main, applied: true }],
    ["a soft-deleted Plan", { ...main, planDeleted: true }],
    ["no Workout", { ...main, workoutGone: true }],
    [
      "a repeated order in the Workout",
      {
        planExercises: [
          { sets: [], slug: "test-bench-press" },
          { order: 1, sets: [], slug: "test-squat" },
        ],
        sessionExercises: [
          {
            sets: [{ recommended: 0, reps: 8, weight: 30 }],
            slug: "test-dumbbell-press",
          },
        ],
      },
    ],
    [
      "a repeated order in the Workout Session",
      {
        ...main,
        sessionExercises: [
          ...main.sessionExercises,
          { order: 1, sets: [logged(8, 30)], slug: "test-cable-fly" },
        ],
      },
    ],
    [
      "more than 50 Exercises in the Workout Session",
      {
        planExercises: [],
        sessionExercises: times(51, () => ({
          sets: [logged(12, 15)],
          slug: "test-cable-fly",
        })),
      },
    ],
    [
      "more than 50 Exercises in the Workout",
      {
        planExercises: times(51, () => ({
          sets: [{ reps: 8, rest: 90, weight: 20 }],
          slug: "test-cable-fly",
        })),
        sessionExercises: [],
      },
    ],
    [
      "more than 100 sets on a Workout Session Exercise",
      {
        planExercises: [],
        sessionExercises: [
          { sets: times(101, () => logged(12, 15)), slug: "test-cable-fly" },
        ],
      },
    ],
    [
      "more than 100 sets on a Workout Exercise",
      {
        planExercises: [
          {
            sets: times(101, () => ({ reps: 8, rest: 90, weight: 20 })),
            slug: "test-squat",
          },
        ],
        sessionExercises: [],
      },
    ],
  ] satisfies [string, Fixture][])(
    "offers and applies nothing for %s",
    async (_, fixture: Fixture) => {
      const { answers, before, rows } = await run(fixture);

      const named =
        fixture.planDeleted !== true && fixture.workoutGone !== true;

      expect(
        answers.map((answer) => ({
          changes: answer.changes,
          planIsNull: answer.plan === null,
          workoutIsNull: answer.workout === null,
        }))
      ).toStrictEqual(
        answers.map(() => ({
          changes: [],
          planIsNull: !named,
          workoutIsNull: !named,
        }))
      );
      expect(rows).toStrictEqual(rows.map(() => before));
    }
  );

  it("offers a Plan Update exactly at the caps", async () => {
    const { answers, rows } = await run({
      planExercises: [
        {
          sets: times(100, () => ({ reps: 8, rest: 90, weight: 20 })),
          slug: "test-squat",
        },
      ],
      sessionExercises: [
        ...times(49, () => ({
          sets: [logged(12, 15)],
          slug: "test-cable-fly",
        })),
        { sets: times(100, () => logged(12, 15)), slug: "test-leg-press" },
      ],
    });

    expect(answers[0].changes.map((change) => change.kind)).toStrictEqual([
      "replace_exercise",
      ...times(49, () => "add_exercise"),
    ]);
    expect(answers[0].changes.at(-1)).toMatchObject({
      exercise_slug: "test-leg-press",
      sets: times(20, () => ({ reps: 12, weight: 15 })),
    });
    expect(rows[1].exercises).toHaveLength(50);
  });

  it.each(setCases)(
    "offers and applies nothing for set changes alone: $name",
    async (setCase) => {
      const seeded = await seed(squatSession(setCase));
      const setIdsBefore = await setIdsOf(seeded);
      const { answers, before, rows } = await runSeeded(seeded);

      expect(answers.map((answer) => answer.changes)).toStrictEqual(
        answers.map(() => [])
      );
      expect(rows.map((after) => after.exercises)).toStrictEqual(
        rows.map(() => before.exercises)
      );
      await expect(setIdsOf(seeded)).resolves.toStrictEqual(setIdsBefore);
    }
  );

  it.each([
    ["with", { includeSetRemovals: true }],
    ["without", { includeSetRemovals: false }],
  ] as const)(
    "offers only Exercise changes next to set changes, %s the set-removal option",
    async (_, options) => {
      const seeded = await seed({
        planExercises: [
          { sets: squatSets, slug: "test-squat" },
          { sets: [{ reps: 12, rest: 90, weight: 0 }], slug: "test-dips" },
          { sets: squatSets, slug: "test-leg-press" },
        ],
        sessionExercises: [
          // A set removed
          { order: 1, sets: [copied(1), copied(3)], slug: "test-squat" },
          // Two sets removed, one added
          { order: 3, sets: [copied(3), added(4, 4)], slug: "test-leg-press" },
          { order: 4, sets: [logged(12, 15)], slug: "test-cable-fly" },
        ],
      });

      const setIdsBefore = await setIdsOf(seeded);
      const { answers, rows } = await runSeeded(seeded, options);

      expect(answers[0].changes).toStrictEqual([
        { exercise_slug: "test-dips", kind: "remove_exercise" },
        {
          exercise_slug: "test-cable-fly",
          kind: "add_exercise",
          sets: [{ reps: 12, weight: 15 }],
        },
      ]);
      expect(answers.some((answer) => "set_removals" in answer)).toBeFalsy();

      const squatRows = [
        planSet(1, 10, 40, 60),
        planSet(2, 8, 50.5, 90),
        planSet(3, 6, 60, 120),
      ];

      expect(rows[1].exercises).toStrictEqual([
        { order: 1, sets: squatRows, slug: "test-squat" },
        { order: 2, sets: squatRows, slug: "test-leg-press" },
        { order: 3, sets: [planSet(1, 12, 15, 90)], slug: "test-cable-fly" },
      ]);
      const setIdsAfter = await setIdsOf(seeded);
      expect([setIdsAfter.get(1), setIdsAfter.get(2)]).toStrictEqual([
        setIdsBefore.get(1),
        setIdsBefore.get(3),
      ]);
    }
  );

  it("offers and applies the removal of an Exercise whose every set was removed", async () => {
    const { answers, rows } = await run(squatSession({ sets: [] }));

    expect(answers.map((answer) => answer.changes)).toStrictEqual([
      [{ exercise_slug: "test-squat", kind: "remove_exercise" }],
      [{ exercise_slug: "test-squat", kind: "remove_exercise" }],
      [],
      [],
    ]);
    expect(rows[1]).toStrictEqual({ applied: true, exercises: [] });
  });

  it("offers nothing for an Exercise replaced and emptied", async () => {
    const { answers, before, rows } = await run({
      planExercises: [{ sets: squatSets, slug: "test-squat" }],
      sessionExercises: [{ sets: [], slug: "test-leg-press" }],
    });

    expect(answers.map((answer) => answer.changes)).toStrictEqual(
      answers.map(() => [])
    );
    expect(rows[1].exercises).toStrictEqual(before.exercises);
  });

  it("answers no set removals with the option, for a Workout that's there or gone", async () => {
    const options = { includeSetRemovals: true };
    const there = await run(main, options);
    const gone = await run({ ...main, workoutGone: true }, options);

    expect(there.answers[0].changes).toStrictEqual(mainChanges);
    expect(
      [...there.answers, ...gone.answers].some(
        (answer) => "set_removals" in answer
      )
    ).toBeFalsy();
  });

  it("answers kg for a User without a Profile", async () => {
    const { answers, rows } = await run({ ...main, userId: unprofiled });
    const [preview] = answers;

    expect(preview.changes).toStrictEqual(mainChanges);
    expect(preview.weight_unit).toBe("kg");
    expect(rows[1]).toStrictEqual(mainAppliedRows);
  });

  it("finds no other User's Workout Session, and changes nothing", async () => {
    const seeded = await seed(main);
    const before = await rowsOf(seeded);

    await expect(
      viaService(seeded.sessionId, false, intruder)
    ).resolves.toBeNull();
    await expect(
      viaService(seeded.sessionId, true, intruder)
    ).resolves.toBeNull();

    await expect(rowsOf(seeded)).resolves.toStrictEqual(before);
  });

  it("finds no Workout Session that doesn't exist", async () => {
    await expect(viaService(randomUUID(), false)).resolves.toBeNull();
    await expect(viaService(randomUUID(), true)).resolves.toBeNull();
  });

  it("writes once when two applies run at once", async () => {
    const copy = await seed(main);
    const expected = await seed(main);
    await viaService(expected.sessionId, true);

    const answers = await Promise.all([
      viaService(copy.sessionId, true),
      viaService(copy.sessionId, true),
    ]);

    const changeCounts = answers.map((answer) => answer?.changes.length);
    expect(changeCounts.toSorted((a, b) => (a ?? 0) - (b ?? 0))).toStrictEqual([
      0, 3,
    ]);
    await expect(rowsOf(copy)).resolves.toStrictEqual(await rowsOf(expected));
  });

  it("writes nothing in preview", async () => {
    const copy = await seed(main);
    const before = await rowsOf(copy);
    await viaService(copy.sessionId, false);
    await expect(rowsOf(copy)).resolves.toStrictEqual(before);
  });
});
