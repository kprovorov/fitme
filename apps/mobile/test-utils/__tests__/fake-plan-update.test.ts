/**
 * The fake Public API's Plan Update routes, through the real client, on the
 * cases and expected values of the services' Plan Update suite
 * (`packages/services/integration/plan-update.test.ts`): a case changed there
 * changes here. Each seeds a Workout Session, runs it through preview, apply,
 * then preview and apply again, and checks each answer and the seeded Plan.
 */
import type { components } from "@fitme/api-client";
import { beforeEach, describe, expect, it } from "@jest/globals";

import { publicApi } from "~/lib/public-api";
import { backend, FAKE_USER_ID } from "~/test-utils/fake-public-api";

/** The Plan Update as the fake answers it: its Routine under `routine` only. */
type PlanUpdate = Omit<components["schemas"]["PlanUpdate"], "workout">;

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
  /** Routine Exercises; `order` defaults to the position from 1. */
  planExercises: { order?: number; sets: PlanSet[]; slug: string }[];
  /** Workout Session Exercises; `order` defaults to the position from 1. */
  sessionExercises: { order?: number; sets: SessionSet[]; slug: string }[];
  userId?: string;
  /** The Workout Session's Routine was deleted. */
  routineGone?: boolean;
}

const times = <T>(n: number, make: (i: number) => T) =>
  Array.from({ length: n }, (_, i) => make(i + 1));

const seed = async (fixture: Fixture) => {
  backend.seedPlan({
    deleted_at: fixture.planDeleted === true ? "2026-10-01T00:00:00Z" : null,
    id: "plan-1",
    name: "PPL",
    routines: [
      {
        exercises: fixture.planExercises.map(({ order, sets, slug }) => ({
          order,
          sets: sets.map((set) => ({
            order: set.order,
            reps_recommended: set.reps,
            rest_recommended: set.rest,
            weight_recommended: set.weight,
          })),
          slug,
        })),
        id: "routine-1",
        name: "Push Day",
      },
    ],
  });

  backend.seed({
    exercises: [],
    finished: true,
    id: "session-1",
    userId: fixture.userId,
    routineId: fixture.routineGone === true ? null : "routine-1",
  });

  for (const [index, exercise] of fixture.sessionExercises.entries()) {
    const exerciseId = `session-1-e${index + 1}`;
    backend.exercises.push({
      exercise_slug: exercise.slug,
      id: exerciseId,
      order: exercise.order ?? index + 1,
      workout_session_id: "session-1",
    });

    for (const [setIndex, set] of exercise.sets.entries()) {
      backend.sets.push({
        id: `${exerciseId}-s${setIndex + 1}`,
        logged_at: null,
        order: set.order ?? setIndex + 1,
        reps_completed: set.reps ?? null,
        reps_recommended: set.recommended ?? null,
        rest_recommended: null,
        weight_completed: set.weight ?? null,
        weight_recommended: null,
        workout_session_exercise_id: exerciseId,
      });
    }
  }

  if (fixture.applied === true) {
    // Applied while the Workout Session had nothing to change
    const { exercises, sets } = backend;
    const [routine] = backend.plans[0].routines;
    const planned = routine.exercises;
    Object.assign(backend, { exercises: [], sets: [] });
    routine.exercises = [];
    await planUpdate(true);
    Object.assign(backend, { exercises, sets });
    routine.exercises = planned;
  }

  if (fixture.finished === false) {
    const session = backend.session("session-1");
    Object.assign(session ?? {}, { finished_at: null });
  }
};

const planUpdate = async (
  apply: boolean,
  query?: { include_set_removals?: boolean },
  id = "session-1"
) => {
  const params = { path: { id }, query };

  const { data } = apply
    ? await publicApi().POST("/v1/workout-sessions/{id}/plan-update", {
        params,
      })
    : await publicApi().GET("/v1/workout-sessions/{id}/plan-update", {
        params,
      });

  if (!data) {
    throw new Error("Expected a Plan Update for the seeded Workout Session");
  }

  return data.data;
};

const optIn = { include_set_removals: true };

const plannedExercises = () =>
  backend.nestedPlan(backend.plans[0]).routines[0].exercises;

/** The seeded Routine's Exercises and sets. */
const rowsOf = () =>
  plannedExercises().map((exercise) => ({
    order: exercise.order,
    sets: exercise.sets.map((set) => ({
      order: set.order,
      reps: set.reps_recommended,
      rest: set.rest_recommended,
      weight: set.weight_recommended,
    })),
    slug: exercise.exercise_slug,
  }));

/** Runs the seeded Workout Session through preview, apply, preview and apply. */
const runSeeded = async (query?: { include_set_removals?: boolean }) => {
  const before = rowsOf();
  const idsBefore = plannedExercises().map(({ id }) => id);

  const preview = await planUpdate(false, query);
  const rows = [rowsOf()];
  const applied = await planUpdate(true, query);
  rows.push(rowsOf());
  const after = await planUpdate(false, query);
  rows.push(rowsOf());
  const again = await planUpdate(true, query);
  rows.push(rowsOf());

  return { answers: [preview, applied, after, again], before, idsBefore, rows };
};

/** Seeds `fixture`, then runs it through preview, apply, preview and apply. */
const run = async (
  fixture: Fixture,
  query?: { include_set_removals?: boolean }
) => {
  await seed(fixture);

  return await runSeeded(query);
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

/** `main`'s Routine once applied: the Squat and the Bench Press keep their sets. */
const mainAppliedRows = [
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
];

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

/** Every set id of the seeded Routine, by Routine Exercise `order`. */
const setIdsOf = () =>
  new Map(
    plannedExercises().map((exercise) => [
      exercise.order,
      exercise.sets.map(({ id }) => id),
    ])
  );

const squatRows = [
  planSet(1, 10, 40, 60),
  planSet(2, 8, 50.5, 90),
  planSet(3, 6, 60, 120),
];

describe("the fake's Plan Update", () => {
  beforeEach(() => {
    backend.reset();
    backend.seedProfile(FAKE_USER_ID, { measurement_system: "us" });
  });

  it("offers and applies every Exercise change, and no set change next to them", async () => {
    await seed(main);
    const setIdsBefore = setIdsOf();
    const { answers, before, idsBefore, rows } = await runSeeded();
    const [preview, applied, after, again] = answers;
    expect(preview).toStrictEqual({
      changes: mainChanges,
      plan: { id: "plan-1", name: "PPL" },
      routine: { cover: null, id: "routine-1", name: "Push Day" },
      set_removals: [],
      weight_unit: "lbs",
    });
    expect(rows).toStrictEqual([
      before,
      mainAppliedRows,
      mainAppliedRows,
      mainAppliedRows,
    ]);

    expect(applied).toStrictEqual(preview);
    const setIdsAfter = setIdsOf();
    expect({
      // The Squat (2) and the Bench Press (4, now 3) keep their sets' rows
      keptSets: [setIdsAfter.get(2), setIdsAfter.get(3)],
      // The replacement keeps its Routine Exercise row
      replaced: plannedExercises()[0].id,
    }).toStrictEqual({
      keptSets: [setIdsBefore.get(2), setIdsBefore.get(4)],
      replaced: idsBefore[0],
    });

    expect([after, again]).toStrictEqual([
      { ...preview, changes: [] },
      { ...preview, changes: [] },
    ]);
  });

  it("caps each Routine Exercise at 20 sets", async () => {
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
    expect(rows[1].map((exercise) => exercise.sets.length)).toStrictEqual([
      19, 20, 20,
    ]);
  });

  it("offers a replacement for the last Exercise deleted and another added", async () => {
    const { answers, idsBefore, rows } = await run({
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
    expect(rows[1]).toStrictEqual([
      { order: 1, sets: [planSet(1, 5, 100, 180)], slug: "test-squat" },
      { order: 2, sets: [planSet(1, 15, 20, 75)], slug: "test-cable-fly" },
    ]);
    // The slot keeps its Routine Exercise row
    expect(plannedExercises()[1].id).toBe(idsBefore[1]);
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
    expect(rows).toStrictEqual(rows.map(() => before));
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
    expect(rows).toStrictEqual(rows.map(() => before));
  });

  it.each([
    ["an open Workout Session", { ...main, finished: false }],
    ["an already applied one", { ...main, applied: true }],
    ["a soft-deleted Plan", { ...main, planDeleted: true }],
    ["no Routine", { ...main, routineGone: true }],
    [
      "a repeated order in the Routine",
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
      "more than 50 Exercises in the Routine",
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
      "more than 100 sets on a Routine Exercise",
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
      const { answers, before, rows } = await run(fixture, optIn);

      const named =
        fixture.planDeleted !== true && fixture.routineGone !== true;

      expect(
        answers.map((answer) => ({
          changes: answer.changes,
          planIsNull: answer.plan === null,
          setRemovals: answer.set_removals,
          routineIsNull: answer.routine === null,
        }))
      ).toStrictEqual(
        answers.map(() => ({
          changes: [],
          planIsNull: !named,
          setRemovals: [],
          routineIsNull: !named,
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
    expect(rows[1]).toHaveLength(50);
  });

  it.each(setCases)(
    "offers and applies nothing for set changes alone: $name",
    async (setCase) => {
      await seed(squatSession(setCase));
      const setIdsBefore = setIdsOf();
      const { answers, before, rows } = await runSeeded(optIn);

      expect(
        answers.map((answer) => [answer.changes, answer.set_removals])
      ).toStrictEqual(answers.map(() => [[], []]));
      expect(rows).toStrictEqual(rows.map(() => before));
      expect(setIdsOf()).toStrictEqual(setIdsBefore);
    }
  );

  it.each([
    ["with", optIn],
    ["without", { include_set_removals: false }],
  ] as const)(
    "offers only Exercise changes next to set changes, %s the set-removal option",
    async (_, query) => {
      await seed({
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

      const setIdsBefore = setIdsOf();
      const { answers, rows } = await runSeeded(query);

      expect(answers[0].changes).toStrictEqual([
        { exercise_slug: "test-dips", kind: "remove_exercise" },
        {
          exercise_slug: "test-cable-fly",
          kind: "add_exercise",
          sets: [{ reps: 12, weight: 15 }],
        },
      ]);
      expect(answers.map((answer) => answer.set_removals)).toStrictEqual(
        answers.map(() => [])
      );

      expect(rows[1]).toStrictEqual([
        { order: 1, sets: squatRows, slug: "test-squat" },
        { order: 2, sets: squatRows, slug: "test-leg-press" },
        { order: 3, sets: [planSet(1, 12, 15, 90)], slug: "test-cable-fly" },
      ]);
      const setIdsAfter = setIdsOf();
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
    expect(rows[1]).toStrictEqual([]);
  });

  it("offers nothing for an Exercise replaced and emptied", async () => {
    const { answers, before, rows } = await run({
      planExercises: [{ sets: squatSets, slug: "test-squat" }],
      sessionExercises: [{ sets: [], slug: "test-leg-press" }],
    });

    expect(answers.map((answer) => answer.changes)).toStrictEqual(
      answers.map(() => [])
    );
    expect(rows[1]).toStrictEqual(before);
  });

  it("answers no set removals with the option, for a Routine that's there or gone", async () => {
    const there = await run(main, optIn);
    backend.reset();
    const gone = await run({ ...main, routineGone: true }, optIn);

    expect(there.answers[0].changes).toStrictEqual(mainChanges);
    expect(
      [...there.answers, ...gone.answers].map((answer) => answer.set_removals)
    ).toStrictEqual([...there.answers, ...gone.answers].map(() => []));
  });

  it("answers the same with the option true or false, and refuses any other value", async () => {
    await seed(squatSession({ sets: [copied(2), copied(3)] }));

    const answers = await Promise.all([
      planUpdate(false),
      planUpdate(false, optIn),
      planUpdate(false, { include_set_removals: false }),
    ]);

    expect(answers).toStrictEqual(answers.map(() => answers[0]));
    await expect(
      planUpdate(false, { include_set_removals: "yes" as never })
    ).rejects.toMatchObject({ code: "invalid_request", status: 400 });
    await expect(
      planUpdate(true, { include_set_removals: "yes" as never })
    ).rejects.toMatchObject({ code: "invalid_request", status: 400 });
  });

  it("answers kg for a User without a Profile", async () => {
    backend.reset();
    const { answers, rows } = await run(main);

    expect(answers[0].changes).toStrictEqual(mainChanges);
    expect(answers[0].weight_unit).toBe("kg");
    expect(rows[1]).toStrictEqual(mainAppliedRows);
  });

  it("offers nothing for a set the User removed through the API", async () => {
    await seed({
      ...squatSession({ sets: [copied(1), copied(2), copied(3)] }),
      finished: false,
    });

    await publicApi().DELETE("/v1/workout-session-sets/{id}", {
      params: { path: { id: "session-1-e1-s2" } },
    });
    await publicApi().POST("/v1/workout-sessions/{id}/finish", {
      params: { path: { id: "session-1" } },
    });

    await expect(planUpdate(true, optIn)).resolves.toMatchObject({
      changes: [],
      set_removals: [],
    });
    expect(rowsOf()[0].sets).toStrictEqual(squatRows);
  });

  it("finds no other User's or missing Workout Session, and changes nothing", async () => {
    await seed({ ...main, userId: "user_other" });
    const before = rowsOf();
    const missing = { code: "not_found", status: 404 };

    await expect(planUpdate(false)).rejects.toMatchObject(missing);
    await expect(planUpdate(true)).rejects.toMatchObject(missing);
    await expect(planUpdate(true, optIn, "nowhere")).rejects.toMatchObject(
      missing
    );

    expect(rowsOf()).toStrictEqual(before);
  });

  it("writes once when two applies run at once", async () => {
    await seed(main);

    const answers = await Promise.all([planUpdate(true), planUpdate(true)]);

    expect(
      answers.map((answer) => answer.changes.length).toSorted((a, b) => a - b)
    ).toStrictEqual([0, 3]);
    expect(rowsOf()).toStrictEqual(mainAppliedRows);
  });

  it("writes nothing in preview", async () => {
    await seed(main);
    const before = rowsOf();

    await planUpdate(false, optIn);

    expect(rowsOf()).toStrictEqual(before);
  });
});
