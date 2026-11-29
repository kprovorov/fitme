import { describe, expect, it } from "@jest/globals";

import type { FullPlan } from "~/hooks/queries/plans";
import {
  comparePlanProposal,
  parseNewPlanProposal,
  parsePlanProposal,
  showNewPlanProposal,
} from "~/lib/plan-proposal";

const set = (id: string, reps: number, weight: number, rest = 90) => ({
  id,
  order: 0,
  reps_recommended: reps,
  rest_recommended: rest,
  weight_recommended: weight,
});

const PLAN: FullPlan = {
  created_at: null,
  description: "Old description",
  experience_level: "intermediate",
  frequency: 3,
  goal: "strength",
  id: "plan-1",
  is_active: true,
  name: "4-Day Strength",
  note: null,
  place: null,
  updated_at: null,
  weight_unit: "kg",
  workout_duration: 60,
  workouts: [
    {
      cover: null,
      description: "",
      exercises: [
        {
          exercise_slug: "squat",
          id: "ex-squat",
          order: 1,
          sets: [set("s1", 8, 80), set("s2", 8, 80), set("s3", 8, 80)],
        },
        {
          exercise_slug: "leg-curl",
          id: "ex-curl",
          order: 2,
          sets: [set("c1", 12, 35)],
        },
      ],
      id: "w-lower",
      name: "Lower A",
      order: 1,
    },
    {
      cover: null,
      description: "",
      exercises: [
        {
          exercise_slug: "bench",
          id: "ex-bench",
          order: 1,
          sets: [set("b1", 5, 100)],
        },
      ],
      id: "w-upper",
      name: "Upper A",
      order: 2,
    },
    {
      cover: null,
      description: "",
      exercises: [
        {
          exercise_slug: "row",
          id: "ex-row",
          order: 1,
          sets: [set("r1", 10, 60)],
        },
      ],
      id: "w-pull",
      name: "Pull",
      order: 3,
    },
  ],
};

/** A proposed set; `id` empty for a new one, which goes without. */
const proposedSet = (id: string, reps: number, weight: number, rest = 90) => {
  const shown = {
    reps_recommended: reps,
    rest_recommended: rest,
    weight_recommended: weight,
  };

  return id ? { ...shown, id } : shown;
};

const INPUT = {
  details: { frequency: 4, goal: null, name: "4-Day Strength" },
  plan_id: "plan-1",
  plan_version: "v1",
  removed_workout_ids: ["w-pull"],
  workouts: [
    {
      description: "",
      exercises: [
        {
          // The ids as Arnold read them, whatever their case
          exercise_slug: "squat",
          id: "EX-SQUAT",
          sets: [
            proposedSet("s1", 8, 80),
            proposedSet("s2", 8, 85),
            proposedSet("", 8, 80),
          ],
        },
        { exercise_slug: "lunge", sets: [proposedSet("", 12, 20)] },
      ],
      id: "w-lower",
      name: "Lower A",
    },
    {
      description: "",
      exercises: [{ exercise_slug: "dip", sets: [proposedSet("", 8, 0)] }],
      name: "Arms",
    },
  ],
};

describe("parsePlanProposal", () => {
  it("reads a change to a Plan", () => {
    expect(parsePlanProposal(INPUT)).toMatchObject({
      planId: "plan-1",
      removedWorkoutIds: ["w-pull"],
      workouts: [{ id: "w-lower" }, { name: "Arms" }],
    });
  });

  it("draws nothing for a new Plan or a malformed input", () => {
    expect(parsePlanProposal({ ...INPUT, plan_id: undefined })).toBeNull();
    expect(parsePlanProposal({ ...INPUT, workouts: "none" })).toBeNull();
    expect(parsePlanProposal(null)).toBeNull();
  });

  it("takes a set with no weight as bodyweight", () => {
    const parsed = parsePlanProposal({
      plan_id: "plan-1",
      workouts: [
        {
          description: "",
          exercises: [
            {
              exercise_slug: "dip",
              sets: [
                {
                  reps_recommended: 8,
                  rest_recommended: 60,
                  weight_recommended: null,
                },
              ],
            },
          ],
          name: "Arms",
        },
      ],
    });

    expect(parsed?.workouts[0]?.exercises[0]?.sets[0]?.weight).toBe(0);
  });
});

describe("comparePlanProposal", () => {
  const proposal = parsePlanProposal(INPUT);

  if (proposal === null) {
    throw new Error("The fixture should parse");
  }

  const shown = comparePlanProposal(proposal, PLAN);

  it("marks each set of a changed Exercise against the Plan", () => {
    const [lower] = shown.workouts;
    const [squat, curl, lunge] = lower?.exercises ?? [];

    expect(lower).toMatchObject({ mark: "changed", name: "Lower A" });
    expect(squat?.mark).toBe("changed");
    expect(squat?.sets.map(({ mark }) => mark)).toStrictEqual([
      null,
      "changed",
      // A removed set stays where it was in the Plan
      "removed",
      "added",
    ]);
    expect(lunge).toMatchObject({ exerciseSlug: "lunge", mark: "added" });
    expect(curl).toMatchObject({ exerciseSlug: "leg-curl", mark: "removed" });
  });

  it("marks a replaced Exercise changed", () => {
    const replaced = parsePlanProposal({
      plan_id: "plan-1",
      workouts: [
        {
          description: "",
          exercises: [
            {
              exercise_slug: "incline-bench",
              id: "ex-bench",
              sets: [proposedSet("b1", 5, 100)],
            },
          ],
          id: "w-upper",
          name: "Upper A",
        },
      ],
    });

    if (replaced === null) {
      throw new Error("The fixture should parse");
    }

    const [upper] = comparePlanProposal(replaced, PLAN).workouts;

    expect(
      upper?.exercises.map(({ exerciseSlug, mark }) => [exerciseSlug, mark])
    ).toStrictEqual([["incline-bench", "changed"]]);
  });

  it("keeps a removed Workout, marked, and appends an added one", () => {
    expect(shown.workouts.map(({ mark, name }) => [name, mark])).toStrictEqual([
      ["Lower A", "changed"],
      ["Pull", "removed"],
      ["Arms", "added"],
    ]);
  });

  it("names the Workouts the proposal leaves as they are", () => {
    expect(shown.unchangedWorkouts).toStrictEqual(["Upper A"]);
  });

  it("counts a Workout sent as the Plan has it as unchanged", () => {
    const same = parsePlanProposal({
      plan_id: "plan-1",
      workouts: [
        {
          description: "",
          exercises: [
            {
              exercise_slug: "bench",
              id: "ex-bench",
              sets: [proposedSet("b1", 5, 100.001)],
            },
          ],
          id: "w-upper",
          name: "Upper A",
        },
      ],
    });

    if (same === null) {
      throw new Error("The fixture should parse");
    }

    const compared = comparePlanProposal(same, PLAN);

    expect(compared.workouts).toStrictEqual([]);
    expect(compared.unchangedWorkouts).toStrictEqual([
      "Lower A",
      "Upper A",
      "Pull",
    ]);
  });

  it("marks a changed set whose only change is its rest", () => {
    const rest = parsePlanProposal({
      plan_id: "plan-1",
      workouts: [
        {
          description: "",
          exercises: [
            {
              exercise_slug: "bench",
              id: "ex-bench",
              sets: [proposedSet("b1", 5, 100, 120)],
            },
          ],
          id: "w-upper",
          name: "Upper A",
        },
      ],
    });

    if (rest === null) {
      throw new Error("The fixture should parse");
    }

    const [upper] = comparePlanProposal(rest, PLAN).workouts;

    expect(upper?.exercises[0]?.sets[0]).toMatchObject({
      mark: "changed",
      rest: 120,
    });
  });

  it("marks the changed details and leaves the same ones out", () => {
    expect(shown.name).toBe("4-Day Strength");
    expect(shown.nameMark).toBeNull();
    expect(shown.details).toStrictEqual([
      { detail: "goal", mark: "removed", value: "strength" },
      { detail: "frequency", mark: "changed", value: 4 },
    ]);
  });

  it("marks a renamed Plan and a detail it didn't have", () => {
    const renamed = parsePlanProposal({
      details: { name: "Push Pull", place: "gym" },
      plan_id: "plan-1",
    });

    if (renamed === null) {
      throw new Error("The fixture should parse");
    }

    expect(comparePlanProposal(renamed, PLAN)).toMatchObject({
      details: [{ detail: "place", mark: "added", value: "gym" }],
      name: "Push Pull",
      nameMark: "changed",
    });
  });

  it("marks nothing without the Plan, and names no removed or unchanged rows", () => {
    const unread = comparePlanProposal(proposal, null);

    expect(unread.workouts.map(({ mark, name }) => [name, mark])).toStrictEqual(
      [
        ["Lower A", null],
        ["Arms", null],
      ]
    );
    expect(
      unread.workouts.flatMap(({ exercises }) =>
        exercises.flatMap(({ mark, sets }) => [
          mark,
          ...sets.map((s) => s.mark),
        ])
      )
    ).toStrictEqual(Array.from({ length: 8 }, () => null));
    expect(unread.unchangedWorkouts).toStrictEqual([]);
    expect(unread.details).toStrictEqual([
      { detail: "frequency", mark: null, value: 4 },
    ]);
  });

  /** A proposal changing only Upper A, to `exercises` under `name`. */
  const upperA = (
    exercises: { exercise_slug: string; id?: string; sets: unknown[] }[],
    description = ""
  ) => {
    const parsed = parsePlanProposal({
      plan_id: "plan-1",
      workouts: [{ description, exercises, id: "w-upper", name: "Upper A" }],
    });

    if (parsed === null) {
      throw new Error("The fixture should parse");
    }

    return comparePlanProposal(parsed, PLAN);
  };

  it("marks a Workout whose only change is its description", () => {
    const described = upperA(
      [
        {
          exercise_slug: "bench",
          id: "ex-bench",
          sets: [proposedSet("b1", 5, 100)],
        },
      ],
      "Heavy day"
    );

    expect(
      described.workouts.map(({ mark, name }) => [name, mark])
    ).toStrictEqual([["Upper A", "changed"]]);
  });

  it("marks an Exercise whose sets only moved, and a Workout whose Exercises did", () => {
    const plan: FullPlan = {
      ...PLAN,
      workouts: [
        {
          cover: null,
          description: "",
          exercises: [
            {
              exercise_slug: "bench",
              id: "ex-a",
              order: 1,
              sets: [set("a1", 5, 100), set("a2", 8, 80)],
            },
            {
              exercise_slug: "fly",
              id: "ex-b",
              order: 2,
              sets: [set("b1", 12, 15)],
            },
            {
              exercise_slug: "dip",
              id: "ex-c",
              order: 3,
              sets: [set("c1", 8, 0)],
            },
          ],
          id: "w-upper",
          name: "Upper A",
          order: 1,
        },
      ],
    };

    const parsed = parsePlanProposal({
      plan_id: "plan-1",
      workouts: [
        {
          description: "",
          exercises: [
            {
              exercise_slug: "dip",
              id: "ex-c",
              sets: [proposedSet("c1", 8, 0)],
            },
            {
              exercise_slug: "bench",
              id: "ex-a",
              sets: [proposedSet("a2", 8, 80), proposedSet("a1", 5, 100)],
            },
          ],
          id: "w-upper",
          name: "Upper A",
        },
      ],
    });

    if (parsed === null) {
      throw new Error("The fixture should parse");
    }

    const [upper] = comparePlanProposal(parsed, plan).workouts;

    expect(upper?.mark).toBe("changed");
    // The removed Fly stays after the Exercise it followed in the Plan
    expect(
      upper?.exercises.map(({ exerciseSlug, mark }) => [exerciseSlug, mark])
    ).toStrictEqual([
      ["dip", null],
      ["bench", "changed"],
      ["fly", "removed"],
    ]);
  });
});

const NEW_PLAN = {
  details: {
    description: "",
    experience_level: null,
    frequency: 3,
    goal: "strength",
    name: "3-Day Full Body",
    place: "gym",
    workout_duration: 60,
  },
  workouts: [
    {
      description: "",
      exercises: [
        {
          exercise_slug: "squat",
          sets: [
            {
              reps_recommended: 8,
              rest_recommended: 90,
              weight_recommended: 24,
            },
            {
              reps_recommended: 8,
              rest_recommended: 90,
              weight_recommended: null,
            },
          ],
        },
      ],
      name: "Full Body A",
    },
    {
      description: "",
      exercises: [
        {
          exercise_slug: "row",
          sets: [
            {
              reps_recommended: 10,
              rest_recommended: 60,
              weight_recommended: 40,
            },
          ],
        },
      ],
      name: "Full Body B",
    },
  ],
};

describe("parseNewPlanProposal", () => {
  it("reads a whole new Plan", () => {
    expect(parseNewPlanProposal(NEW_PLAN)).toMatchObject({
      details: { frequency: 3, name: "3-Day Full Body" },
      workouts: [{ name: "Full Body A" }, { name: "Full Body B" }],
    });
  });

  it("draws nothing for a change or a malformed input", () => {
    expect(parseNewPlanProposal(INPUT)).toBeNull();
    expect(parseNewPlanProposal({ ...NEW_PLAN, workouts: "none" })).toBeNull();
    expect(parseNewPlanProposal(null)).toBeNull();
  });

  it("draws nothing for a new Plan without a name or a Workout", () => {
    expect(parseNewPlanProposal({})).toBeNull();
    expect(parseNewPlanProposal({ ...NEW_PLAN, details: {} })).toBeNull();
    expect(parseNewPlanProposal({ ...NEW_PLAN, workouts: [] })).toBeNull();
  });
});

describe("showNewPlanProposal", () => {
  const proposal = parseNewPlanProposal(NEW_PLAN);

  if (proposal === null) {
    throw new Error("The fixture should parse");
  }

  const shown = showNewPlanProposal(proposal);

  it("shows the name and only the details it sets, but the duration", () => {
    expect(shown.name).toBe("3-Day Full Body");
    expect(shown.nameMark).toBeNull();
    expect(shown.details).toEqual([
      { detail: "goal", mark: null, value: "strength" },
      { detail: "frequency", mark: null, value: 3 },
      { detail: "place", mark: null, value: "gym" },
    ]);
    expect(shown.workoutDuration).toBe(60);
  });

  it("marks nothing, every Workout, Exercise and set being new", () => {
    expect(shown.unchangedWorkouts).toEqual([]);
    expect(shown.workouts.map(({ mark, name }) => [name, mark])).toEqual([
      ["Full Body A", null],
      ["Full Body B", null],
    ]);

    const marks = shown.workouts.flatMap(({ exercises }) =>
      exercises.flatMap((exercise) => [
        exercise.mark,
        ...exercise.sets.map(({ mark }) => mark),
      ])
    );

    expect(marks.every((mark) => mark === null)).toBe(true);
  });

  it("keeps a set with no weight weightless", () => {
    expect(
      shown.workouts[0]?.exercises[0]?.sets.map(({ weight }) => weight)
    ).toEqual([24, 0]);
  });

  it("shows no details for a Plan that leaves them unset", () => {
    const bare = parseNewPlanProposal({
      ...NEW_PLAN,
      details: { frequency: 3, name: "Bare" },
    });

    expect(bare && showNewPlanProposal(bare).details).toEqual([
      { detail: "frequency", mark: null, value: 3 },
    ]);
    expect(bare && showNewPlanProposal(bare).workoutDuration).toBeNull();
  });
});
