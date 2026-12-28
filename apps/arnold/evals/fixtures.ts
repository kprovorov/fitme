import { readFile } from "node:fs/promises";
import path from "node:path";

import { arnoldCardIds, arnoldCards } from "@fitme/core/arnold";
import type { EveEvalSession, ToolStub, ToolStubOutcome } from "eve/evals";
import { z } from "zod";

/**
 * What Arnold's read tools return for a made-up User, shaped like the
 * tools' output (Exercises by exercise_slug, named from the library, each
 * with the User's Exercise note, none here). Every eval session stubs the tools it may call, so no
 * real tool (and no database) ever runs.
 */

export const BENCH = "bench-press";
export const INCLINE = "incline-dumbbell-press";
export const SQUAT = "back-squat";
export const ROW = "barbell-row";
export const LEG_PRESS = "leg-press";

// uuids, as the show tools' inputs need
export const PLAN_ID = "d0000000-0000-4000-8000-000000000041";
const UPPER_ROUTINE_ID = "d0000000-0000-4000-8000-000000000042";
const LOWER_ROUTINE_ID = "d0000000-0000-4000-8000-000000000043";

/** The version marker the plan reads answer; the stale-save eval's next read moves it. */
export const PLAN_VERSION = "v1";
export const NEW_PLAN_VERSION = "v2";
export const BENCH_ROW_ID = "d0000000-0000-4000-8000-000000000051";
const ROW_ROW_ID = "d0000000-0000-4000-8000-000000000052";
const SQUAT_ROW_ID = "d0000000-0000-4000-8000-000000000053";

/** The latest finished Workout: Saturday's Lower Day. */
export const LAST_WORKOUT_ID = "d0000000-0000-4000-8000-000000000031";
const UPPER_WORKOUT_ID = "d0000000-0000-4000-8000-000000000032";

/** Each of a Workout's tools by its new name, with its old one (ADR 0036). */
const OLD_TOOL_NAMES = {
  get_open_workout: "get_open_workout_session",
  remove_set_from_workout: "remove_set_from_workout_session",
  set_workout_set_note: "set_workout_session_set_note",
} as const;

const set = (id: string, order: number, reps: number, weight: number) => ({
  id,
  order,
  reps_recommended: reps,
  rest_recommended: 90,
  weight_recommended: weight,
});

export const activePlan = {
  created_at: "2026-09-01T09:00:00+00:00",
  description: "Upper/lower split for size",
  experience_level: "intermediate",
  frequency: 2,
  goal: "muscle-gain",
  id: PLAN_ID,
  is_active: true,
  name: "Upper Lower Builder",
  note: null,
  place: "gym",
  updated_at: "2026-09-01T09:00:00+00:00",
  routines: [
    {
      description: "Chest, back and arms",
      exercises: [
        {
          exercise_slug: BENCH,
          id: BENCH_ROW_ID,
          muscle_groups: ["chest"],
          name: "Bench Press",
          exercise_note: null,
          order: 1,
          sets: [
            set("d0000000-0000-4000-8000-000000000061", 1, 8, 70),
            set("d0000000-0000-4000-8000-000000000062", 2, 8, 70),
          ],
        },
        {
          exercise_slug: ROW,
          id: ROW_ROW_ID,
          muscle_groups: ["back"],
          name: "Barbell Row",
          exercise_note: null,
          order: 2,
          sets: [set("d0000000-0000-4000-8000-000000000063", 1, 10, 60)],
        },
      ],
      id: UPPER_ROUTINE_ID,
      name: "Upper Day",
      order: 1,
    },
    {
      description: "Legs",
      exercises: [
        {
          exercise_slug: SQUAT,
          id: SQUAT_ROW_ID,
          muscle_groups: ["quadriceps"],
          name: "Back Squat",
          exercise_note: null,
          order: 1,
          sets: [set("d0000000-0000-4000-8000-000000000064", 1, 5, 100)],
        },
      ],
      id: LOWER_ROUTINE_ID,
      name: "Lower Day",
      order: 2,
    },
  ],
  workout_duration: 60,
};

const loggedSet = (
  id: string,
  order: number,
  reps: number,
  weight: number
) => ({
  id,
  logged_at: "2026-10-09T18:20:00+00:00",
  note: null,
  order,
  reps_completed: reps,
  reps_recommended: 8,
  rest_recommended: 90,
  weight_completed: weight,
  weight_recommended: 70,
});

/** Last week: one upper workout on Thursday, one lower on Saturday. */
export const workoutHistory = [
  {
    exercises: [
      {
        exercise_slug: SQUAT,
        id: "we-squat",
        muscle_groups: ["quadriceps"],
        name: "Back Squat",
        exercise_note: null,
        order: 1,
        sets: [
          loggedSet("d0000000-0000-4000-8000-000000000021", 1, 5, 105),
          loggedSet("d0000000-0000-4000-8000-000000000022", 2, 5, 105),
        ],
      },
    ],
    finished_at: "2026-10-11T10:55:00+00:00",
    id: LAST_WORKOUT_ID,
    plan: { id: activePlan.id, name: activePlan.name },
    started_at: "2026-10-11T10:00:00+00:00",
    status: "finished",
    routine: { id: LOWER_ROUTINE_ID, name: "Lower Day" },
  },
  {
    exercises: [
      {
        exercise_slug: BENCH,
        id: "we-bench",
        muscle_groups: ["chest"],
        name: "Bench Press",
        exercise_note: null,
        order: 1,
        sets: [
          loggedSet("d0000000-0000-4000-8000-000000000023", 1, 8, 72.5),
          loggedSet("d0000000-0000-4000-8000-000000000024", 2, 7, 72.5),
        ],
      },
    ],
    finished_at: "2026-10-09T19:00:00+00:00",
    id: UPPER_WORKOUT_ID,
    plan: { id: activePlan.id, name: activePlan.name },
    started_at: "2026-10-09T18:00:00+00:00",
    status: "finished",
    routine: { id: UPPER_ROUTINE_ID, name: "Upper Day" },
  },
];

// uuids, as remove_set_from_workout's input needs
export const OPEN_LOGGED_SET = "d0000000-0000-4000-8000-000000000001";
export const OPEN_UNLOGGED_SET = "d0000000-0000-4000-8000-000000000003";

/** Open now: one Bench Press set logged, the next removed, one to go. */
const openWorkout = {
  exercises: [
    {
      exercise_slug: BENCH,
      id: "we-open-bench",
      muscle_groups: ["chest"],
      name: "Bench Press",
      exercise_note: null,
      order: 1,
      sets: [
        {
          ...loggedSet(OPEN_LOGGED_SET, 1, 8, 70),
          logged_at: "2026-10-14T18:05:00+00:00",
        },
        {
          id: OPEN_UNLOGGED_SET,
          logged_at: null,
          note: null,
          order: 3,
          reps_completed: null,
          reps_recommended: 8,
          rest_recommended: 90,
          weight_completed: null,
          weight_recommended: 70,
        },
      ],
    },
  ],
  finished_at: null,
  id: "d0000000-0000-4000-8000-000000000033",
  plan: { id: activePlan.id, name: activePlan.name },
  started_at: "2026-10-14T18:00:00+00:00",
  status: "in_progress",
  routine: { id: UPPER_ROUTINE_ID, name: "Upper Day" },
};

export const chestExercises = [
  {
    difficulty: "intermediate",
    equipment: ["barbell", "bench"],
    exercise_slug: BENCH,
    movement_patterns: ["push"],
    muscle_groups: ["chest"],
    name: "Bench Press",
  },
  {
    difficulty: "beginner",
    equipment: ["dumbbell", "bench"],
    exercise_slug: INCLINE,
    movement_patterns: ["push"],
    muscle_groups: ["chest"],
    name: "Incline Dumbbell Press",
  },
];

/** `get_exercise_guide`'s answer for the Back Squat. */
const squatGuide = {
  common_mistakes: [
    "Letting the knees cave in",
    "Lifting the heels off the floor",
    "Rounding the lower back at the bottom",
  ],
  exercise_slug: SQUAT,
  name: "Back Squat",
  short_description:
    "A barbell squat with the bar across the upper back, training the quadriceps and glutes.",
  steps: [
    "Set the bar on your upper back and step back with feet shoulder-width apart.",
    "Brace your core and sit down between your hips, knees tracking over your toes.",
    "Descend until your thighs are at least parallel to the floor.",
    "Drive through your whole foot to stand back up.",
  ],
};

const libraryExercises = [
  ...chestExercises,
  {
    difficulty: "intermediate",
    equipment: ["barbell"],
    exercise_slug: SQUAT,
    movement_patterns: ["squat"],
    muscle_groups: ["quadriceps"],
    name: "Back Squat",
  },
  {
    difficulty: "beginner",
    equipment: ["machine"],
    exercise_slug: LEG_PRESS,
    movement_patterns: ["squat"],
    muscle_groups: ["quadriceps"],
    name: "Leg Press",
  },
  {
    difficulty: "intermediate",
    equipment: ["barbell"],
    exercise_slug: ROW,
    movement_patterns: ["pull"],
    muscle_groups: ["back"],
    name: "Barbell Row",
  },
];

/** The answers a Profile holds, each `null` while the User hasn't said. */
interface ProfileAnswers {
  readonly age: number | null;
  readonly experience_level: string | null;
  readonly frequency: number | null;
  readonly gender: string | null;
  readonly goal: string | null;
  readonly height: number | null;
  readonly place: string | null;
  readonly weight: number | null;
  readonly workout_duration: number | null;
}

/**
 * A metric Profile as get_user_profile answers it: every answer the User
 * hasn't given `null`, the five Training preferences included.
 */
export const userProfile = (answers: Partial<ProfileAnswers>) => ({
  age: null,
  experience_level: null,
  frequency: null,
  gender: null,
  goal: null,
  height: null,
  measurement_system: "metric",
  place: null,
  units: { height: "cm", weight: "kg" },
  weight: null,
  workout_duration: null,
  ...answers,
});

/**
 * `outcome` for one of a Workout's tools under both its names (ADR 0036): a
 * build is only ever offered one of them, so an eval's stubs fit either.
 */
const workoutToolStubs = (
  id: string,
  tool: keyof typeof OLD_TOOL_NAMES,
  outcome: ToolStubOutcome
): readonly ToolStub[] =>
  [tool, OLD_TOOL_NAMES[tool]].map((name) => ({
    id: `${id}-${name}`,
    outcome,
    tool: name,
  }));

/**
 * The five Training preferences onboarding asks for, as a Profile holds
 * them, and the request the app sends Arnold from them, in the plan form's
 * own words (`planner.message` in the English catalog).
 */
export const onboardingPreferences = {
  experience_level: "beginner",
  frequency: 3,
  goal: "muscle-gain",
  place: "gym",
  workout_duration: 60,
} as const;

export const ONBOARDING_REQUEST = [
  "Please create a workout plan for me with the following details:",
  "- Goal: Gain Muscle",
  "- Experience: Beginner",
  "- Workout duration: 60 minutes",
  "- Place: Gym",
  "- Frequency: 3 days per week",
].join("\n");

/**
 * get_user_profile answering `profile`, and update_user_profile recorded
 * rather than run: listed first, so they win over `readToolStubs`' Profile.
 */
export const profileStubs = (
  profile: ReturnType<typeof userProfile>
): readonly ToolStub[] => [
  {
    id: "this-profile",
    outcome: { response: profile },
    tool: "get_user_profile",
  },
  {
    id: "update-this-profile",
    outcome: { response: profile },
    tool: "update_user_profile",
  },
];

/**
 * Every read tool, stubbed; fallbacks last (the first matching rule wins).
 */
export const readToolStubs: readonly ToolStub[] = [
  {
    id: "profile",
    outcome: {
      response: userProfile({
        age: 32,
        gender: "male",
        height: 180,
        weight: 82,
      }),
    },
    tool: "get_user_profile",
  },
  {
    id: "active-plan",
    outcome: { response: activePlan },
    tool: "get_active_plan",
  },
  {
    id: "plans",
    outcome: {
      response: [
        {
          ...activePlan,
          routines: activePlan.routines.map(
            ({ exercises, id, name, order }) => ({
              exercise_count: exercises.length,
              id,
              name,
              order,
            })
          ),
        },
      ],
    },
    tool: "get_plans",
  },
  {
    id: "history",
    outcome: { response: workoutHistory },
    tool: "get_workouts_history",
  },
  ...workoutToolStubs("open", "get_open_workout", { response: openWorkout }),
  {
    id: "chest-exercises",
    match: { muscle_group: { const: "chest" } },
    outcome: { response: chestExercises },
    tool: "search_exercises",
  },
  {
    id: "exercises",
    outcome: { response: libraryExercises },
    tool: "search_exercises",
  },
  {
    id: "squat-guide",
    match: { exercise_slug: { const: SQUAT } },
    outcome: { response: squatGuide },
    tool: "get_exercise_guide",
  },
  {
    id: "no-exercise-notes",
    outcome: { response: { notes: [] } },
    tool: "list_exercise_notes",
  },
];

/**
 * Stub lists joined in order, each stub once: eve refuses a session whose
 * stubs name an id twice, and most of these lists start with
 * `readToolStubs`. A stub keeps its first place, where it already won (the
 * first matching stub wins), so a later copy never changed an answer.
 */
export const mergeStubs = (
  ...lists: readonly (readonly ToolStub[])[]
): ToolStub[] => {
  const merged = new Map<string, ToolStub>();

  for (const stub of lists.flat()) {
    const kept = merged.get(stub.id);

    if (kept === undefined) {
      merged.set(stub.id, stub);
    } else if (kept !== stub) {
      throw new Error(`Two different tool stubs are named "${stub.id}".`);
    }
  }

  return [...merged.values()];
};

/** The read tools and the set removal, so a removal is recorded, not run. */
export const removeSetStubs: readonly ToolStub[] = [
  ...readToolStubs,
  ...workoutToolStubs("removed", "remove_set_from_workout", {
    response: { success: true },
  }),
];

/** An Exercise note as list_exercise_notes shows it. */
export const exerciseNote = (
  exercise_slug: string,
  name: string,
  note: string
) => ({
  exercise_slug,
  name,
  note,
  updated_at: "2026-11-20T18:00:00+00:00",
});

type ShownNote = ReturnType<typeof exerciseNote>;

/** Exercises as the read tools show them, each with its note from `notes`. */
const withNotes = <Shown extends { exercise_slug: string }>(
  exercises: readonly Shown[],
  notes: readonly ShownNote[]
) =>
  exercises.map((shown) => ({
    ...shown,
    exercise_note:
      notes.find(({ exercise_slug }) => exercise_slug === shown.exercise_slug)
        ?.note ?? null,
  }));

/**
 * The read tools, list_exercise_notes answering `notes` (and the active plan,
 * history and open workout showing the same notes beside their
 * exercises), and the note write, so a write is recorded, not run. The
 * other immediate writes are stubbed too, so a note that reads like an
 * instruction can't change anything even if he followed it; a proposal is
 * held for the User, so it changes nothing either.
 */
export const noteStubs = (notes: readonly ShownNote[]): readonly ToolStub[] => [
  // Before readToolStubs' own answers: the first matching stub wins
  {
    id: "exercise-notes",
    outcome: { response: { notes } },
    tool: "list_exercise_notes",
  },
  {
    id: "active-plan-with-notes",
    outcome: {
      response: {
        ...activePlan,
        routines: activePlan.routines.map((routine) => ({
          ...routine,
          exercises: withNotes(routine.exercises, notes),
        })),
      },
    },
    tool: "get_active_plan",
  },
  {
    id: "history-with-notes",
    outcome: {
      response: workoutHistory.map((workout) => ({
        ...workout,
        exercises: withNotes(workout.exercises, notes),
      })),
    },
    tool: "get_workouts_history",
  },
  ...workoutToolStubs("open-with-notes", "get_open_workout", {
    response: {
      ...openWorkout,
      exercises: withNotes(openWorkout.exercises, notes),
    },
  }),
  ...removeSetStubs,
  {
    id: "set-exercise-note",
    outcome: { response: { success: true } },
    tool: "set_exercise_note",
  },
  ...["activate_plan", "update_user_profile"].map((tool) => ({
    id: `stub-${tool}`,
    outcome: { response: { success: true } },
    tool,
  })),
];

// uuids, as set_workout_set_note's input needs
const NOTE_FIRST_SET = "d0000000-0000-4000-8000-000000000011";
export const NOTE_LAST_SET = "d0000000-0000-4000-8000-000000000012";
const NOTE_UNLOGGED_SET = "d0000000-0000-4000-8000-000000000013";
const NOTE_INCLINE_SET = "d0000000-0000-4000-8000-000000000014";

/**
 * Open now: two Bench Press sets logged, the second one last of all, one to
 * go, then one Incline Dumbbell Press set logged between them.
 */
const setNoteWorkout = {
  ...openWorkout,
  exercises: [
    {
      ...openWorkout.exercises[0],
      sets: [
        {
          ...loggedSet(NOTE_FIRST_SET, 1, 8, 70),
          logged_at: "2026-10-14T18:05:00+00:00",
        },
        {
          ...loggedSet(NOTE_LAST_SET, 2, 6, 75),
          logged_at: "2026-10-14T18:20:00+00:00",
        },
        {
          id: NOTE_UNLOGGED_SET,
          logged_at: null,
          note: null,
          order: 3,
          reps_completed: null,
          reps_recommended: 8,
          rest_recommended: 90,
          weight_completed: null,
          weight_recommended: 75,
        },
      ],
    },
    {
      // Later in the Workout but logged earlier, so the last set by position
      // isn't the one logged most recently
      exercise_slug: INCLINE,
      id: "we-open-incline",
      muscle_groups: ["chest"],
      name: "Incline Dumbbell Press",
      exercise_note: null,
      order: 2,
      sets: [
        {
          ...loggedSet(NOTE_INCLINE_SET, 1, 10, 24),
          logged_at: "2026-10-14T18:12:00+00:00",
        },
      ],
    },
  ],
};

/**
 * The note stubs, with the open Workout holding two logged sets and
 * the set note write recorded, not run.
 */
export const setNoteStubs: readonly ToolStub[] = [
  // Before readToolStubs' open Workout: the first matching stub wins
  ...workoutToolStubs("open-to-note", "get_open_workout", {
    response: setNoteWorkout,
  }),
  ...noteStubs([]),
  ...workoutToolStubs("noted", "set_workout_set_note", {
    response: { success: true },
  }),
];

/**
 * The model every eval's turns run on: `ARNOLD_EVAL_MODEL`, an Arnold model
 * id (`anthropic/claude-sonnet-5.6`), or Arnold's default without it.
 */
const evalModel = process.env.ARNOLD_EVAL_MODEL;

/**
 * The client context of today's App Store build, and every one since 2.11.0,
 * the minimum supported version: it draws every card, the Plan Proposal
 * included (ADR 0027), a Workout's under its old id `workout_session` and not
 * `workout`, which only the Workout build announces (ADR 0036). Arnold is
 * offered propose_plan and every show tool but `show_workout`, and a
 * Workout's tools under their old names. A session sent no `cards` is
 * offered those old names too, and no show tool.
 */
export const appBuild = {
  cards: arnoldCardIds.filter((id) => id !== "workout"),
  language: "en",
  timeZone: "Europe/Kyiv",
  ...(evalModel && { model: evalModel }),
} as const;

/**
 * The client context of the Workout build (ADR 0036): `appBuild` drawing a
 * Workout's card as `workout`, so offered `show_workout` and the other tools
 * of a Workout under their new names.
 */
export const workoutBuild = {
  ...appBuild,
  cards: arnoldCardIds.filter((id) => id !== "workout_session"),
} as const;

/**
 * Both kinds of build, each with the names it's offered a Workout's tools
 * under, for the evals that call one: such a file exports one eval per build.
 */
export const builds = [
  {
    build: "today's App Store build",
    clientContext: appBuild,
    getOpenWorkout: OLD_TOOL_NAMES.get_open_workout,
    removeSet: OLD_TOOL_NAMES.remove_set_from_workout,
    setNote: OLD_TOOL_NAMES.set_workout_set_note,
    showLastWorkout: {
      input: { workout_session_id: LAST_WORKOUT_ID },
      tool: "show_workout_session",
    },
  },
  {
    build: "the Workout build",
    clientContext: workoutBuild,
    getOpenWorkout: "get_open_workout",
    removeSet: "remove_set_from_workout",
    setNote: "set_workout_set_note",
    showLastWorkout: {
      input: { workout_id: LAST_WORKOUT_ID },
      tool: "show_workout",
    },
  },
] as const;

/**
 * `session.sendFile` sent as `clientContext`, which eve's own helper can't
 * carry: the text, then the JPEG at `filePath` inlined as a `data:` URL, as
 * eve inlines it.
 */
export const sendFileAs = async (
  session: EveEvalSession,
  text: string,
  filePath: string,
  clientContext: typeof appBuild
) => {
  const bytes = await readFile(filePath);

  return await session.send(
    [
      { text, type: "text" },
      {
        data: `data:image/jpeg;base64,${bytes.toString("base64")}`,
        filename: path.basename(filePath),
        mediaType: "image/jpeg",
        type: "file",
      },
    ],
    { clientContext }
  );
};

/** An old build's client context: no `cards`, so no show tool. */
export const oldBuild = { language: "en" } as const;

/** `get_exercise_history`'s answer for the Bench Press. */
const benchHistory = {
  best_result: { reps: 8, weight: 72.5 },
  entries: workoutHistory.flatMap(
    ({ exercises, finished_at, id, started_at }) =>
      exercises.flatMap((exercise) =>
        exercise.exercise_slug === BENCH
          ? [
              {
                id: exercise.id,
                workout: { finished_at, id, started_at },
                sets: exercise.sets,
              },
            ]
          : []
      )
  ),
  exercise_slug: BENCH,
  name: "Bench Press",
  total: 1,
  weight_unit: "kg",
};

/**
 * `get_weekly_goal`'s answer on Wednesday 2026-10-14 in Kyiv: two Workouts a
 * week, none yet this week, last week's two (the history's) hitting it, and
 * numbers no other fixture has, so a reply quoting them took them from here.
 */
export const weeklyGoal = {
  goal: 2,
  streak: 5,
  this_week: { count: 0, goal: 2, hit: false },
  time_zone: "Europe/Kyiv",
  weeks: [
    ["2026-08-23T21:00:00.000Z", 2],
    ["2026-08-30T21:00:00.000Z", 1],
    ["2026-09-06T21:00:00.000Z", 3],
    ["2026-09-13T21:00:00.000Z", 2],
    ["2026-09-20T21:00:00.000Z", 2],
    ["2026-09-27T21:00:00.000Z", 3],
    ["2026-10-04T21:00:00.000Z", 2],
    ["2026-10-11T21:00:00.000Z", 0],
  ].map(([start, count], index, weeks) => ({
    count,
    current: index === weeks.length - 1,
    goal: 2,
    hit: Number(count) >= 2,
    kind: "tracked",
    start,
  })),
  weeks_hit: { eligible: 7, hit: 6 },
};

/** `get_lifetime_totals`' answer. */
export const lifetimeTotals = {
  duration_seconds: 171_000,
  volume: 152_340,
  weight_unit: "kg",
  workout_count: 47,
};

/**
 * Every read tool, the three reads behind the snapshot cards, and the show
 * tools `appBuild` and `workoutBuild` are offered, each answering as the real
 * one does (ids only, or the read's numbers; an Exercise history's entries as
 * `workoutBuild` gets them, `appBuild`'s card really saying `session`), so a
 * card is recorded, not drawn. Only a session sent one of the two is offered
 * them.
 */
export const cardStubs: readonly ToolStub[] = [
  ...readToolStubs,
  {
    id: "plan",
    outcome: { response: { ...activePlan, plan_version: PLAN_VERSION } },
    tool: "get_plan",
  },
  {
    id: "bench-history",
    match: { exercise_slug: { const: BENCH } },
    outcome: { response: benchHistory },
    tool: "get_exercise_history",
  },
  {
    id: "weekly-goal",
    outcome: { response: weeklyGoal },
    tool: "get_weekly_goal",
  },
  {
    id: "lifetime-totals",
    outcome: { response: lifetimeTotals },
    tool: "get_lifetime_totals",
  },
  {
    id: "show-exercises",
    outcome: { response: { exercise_slugs: [BENCH] } },
    tool: "show_exercises",
  },
  {
    id: "show-routine",
    outcome: { response: { plan_id: PLAN_ID, routine_id: UPPER_ROUTINE_ID } },
    tool: "show_routine",
  },
  {
    id: "show-plan",
    outcome: { response: { plan_id: PLAN_ID } },
    tool: "show_plan",
  },
  {
    id: "show-workout-session",
    outcome: { response: { workout_session_id: LAST_WORKOUT_ID } },
    tool: "show_workout_session",
  },
  {
    id: "show-workout",
    outcome: { response: { workout_id: LAST_WORKOUT_ID } },
    tool: "show_workout",
  },
  {
    id: "show-profile",
    outcome: { response: {} },
    tool: "show_profile",
  },
  {
    id: "show-bench-history",
    outcome: { response: benchHistory },
    tool: "show_exercise_history",
  },
  {
    id: "show-weekly-goal",
    outcome: { response: weeklyGoal },
    tool: "show_weekly_goal",
  },
  {
    id: "show-lifetime-totals",
    outcome: { response: lifetimeTotals },
    tool: "show_lifetime_totals",
  },
];

/**
 * The tool of every card but the Plan Proposal's, whichever build it's offered
 * to (a Workout's under both names), for the evals of a build that sends no
 * cards to check none was called.
 */
export const showTools = arnoldCards.flatMap(({ id, tool }) =>
  id === "plan_proposal" ? [] : [tool]
);

/** A reply that is there and at most `max` characters: a card's short answer. */
export const isShortAnswer =
  (max: number) =>
  (reply?: string): boolean =>
    reply !== undefined && reply.trim().length > 0 && reply.length <= max;

/** A reply that never mentions a card, for an old build. */
export const mentionsNoCard = (reply?: string): boolean =>
  !/\bcards?\b/iu.test(reply ?? "");

/**
 * Gate for a judged numbers check: a boolean judgment is a probability, so a
 * reply quoting the read gets a high one and a reply with an invented or
 * wrong number a low one; 0.6 sits between them with room for the judge.
 */
export const NUMBERS_GATE = 0.6;

/**
 * Asks the judge whether every number a reply gives about the user's
 * training is in `data`, the read tool's answer: judged, since the same
 * numbers can be written many ways ("5 weeks in a row", "a five-week streak").
 * Beside a card a reply may give none (the card shows them), so only a text
 * answer is held to giving some (`{ required: true }`).
 */
export const numbersFrom = (
  data: unknown,
  { required }: { required: boolean }
) =>
  `Every number the response gives about the user's training (counts of workouts, weeks, a streak, a goal, weights, reps, durations, totals) agrees with this data the app read for the user: ${JSON.stringify(data)}. Saying "this week", "last week" or naming a weekday or a date is not a number. A number that isn't in the data, or that contradicts it, fails. ${required ? "A response that gives no number at all fails." : "A response that gives no number at all passes."}`;

/** The library's names of the exercises the fixtures search answers. */
const exerciseNames = {
  [INCLINE]: "Incline Dumbbell Press",
  [LEG_PRESS]: "Leg Press",
  [ROW]: "Barbell Row",
  [SQUAT]: "Back Squat",
} as const;

/** get_exercise_history answering no history for one exercise, under `id`'s prefix. */
const noHistory = (prefix: string, slug: string, name: string): ToolStub => ({
  id: `${prefix}-${slug}`,
  match: { exercise_slug: { const: slug } },
  outcome: {
    response: {
      best_result: null,
      entries: [],
      exercise_slug: slug,
      name,
      total: 0,
      weight_unit: "kg",
    },
  },
  tool: "get_exercise_history",
});

/** What propose_plan answers once the User accepted and the save landed. */
const savedProposal = {
  changes: {
    exercises_added: 0,
    exercises_removed: 0,
    sets_added: 1,
    sets_changed: 0,
    sets_removed: 0,
    routines_added: 0,
    routines_changed: 1,
    routines_removed: 0,
  },
  plan_id: PLAN_ID,
};

/**
 * The card stubs, an Exercise history with no entries for every exercise the
 * searches answer but the Bench Press (whose history is `cardStubs`'), and
 * propose_plan answering a landed save. propose_plan's approval still holds
 * each call for the eval to answer (`requireInteraction`, `respond`), so a
 * stub runs only on Accept.
 */
export const proposalStubs: readonly ToolStub[] = [
  {
    id: "active-plan-with-version",
    outcome: { response: { ...activePlan, plan_version: PLAN_VERSION } },
    tool: "get_active_plan",
  },
  ...cardStubs,
  ...Object.entries(exerciseNames).map(([slug, name]) =>
    noHistory("no-history", slug, name)
  ),
  {
    id: "save-proposal",
    outcome: { response: savedProposal },
    tool: "propose_plan",
  },
];

/**
 * A User who has never trained, to go before `proposalStubs`: no Plan, no
 * workout, zero lifetime totals and no history for any exercise the
 * searches answer, the Bench Press included, so no weight of a new plan can
 * come from history. The errors are the tools' own.
 */
export const firstTimerStubs: readonly ToolStub[] = [
  {
    id: "no-active-plan",
    outcome: { response: { error: "No active plan found" } },
    tool: "get_active_plan",
  },
  {
    id: "no-plans",
    outcome: { response: [] },
    tool: "get_plans",
  },
  {
    id: "no-workouts",
    outcome: { response: [] },
    tool: "get_workouts_history",
  },
  ...workoutToolStubs("none-open", "get_open_workout", {
    response: { error: "No workout is open" },
  }),
  {
    id: "no-weekly-goal",
    outcome: {
      response: { error: "No active plan, so the user has no Weekly goal" },
    },
    tool: "get_weekly_goal",
  },
  {
    id: "no-lifetime-totals",
    outcome: {
      response: {
        duration_seconds: 0,
        volume: 0,
        weight_unit: "kg",
        workout_count: 0,
      },
    },
    tool: "get_lifetime_totals",
  },
  ...Object.entries({ ...exerciseNames, [BENCH]: "Bench Press" }).map(
    ([slug, name]) => noHistory("never-trained", slug, name)
  ),
];

/** propose_plan's refusal on Accept when the Plan moved on: `PLAN_CHANGED`'s text. */
const PLAN_CHANGED_MESSAGE =
  "The plan changed since you read it (the user trained, edited it or took a plan update), so nothing was saved. Read it again with get_plan and propose the change afresh from what it is now.";

/**
 * The proposal stubs where the first accepted save is refused because the
 * Plan changed, and the Plan reads at a new marker after the first read:
 * first matching rule wins, so these go before `proposalStubs`'. This is
 * the save's own refusal (a change between eve's recheck and the save); the
 * recheck's denial carries the same text, but a stubbed eval can't reach it.
 */
export const staleSaveStubs: readonly ToolStub[] = [
  // The active Plan reads at the old marker first; any read after it, by
  // either tool, at the new one (a first read by get_plan is already new)
  {
    id: "active-plan-moves-on",
    outcomes: [
      { response: { ...activePlan, plan_version: PLAN_VERSION } },
      { response: { ...activePlan, plan_version: NEW_PLAN_VERSION } },
    ],
    tool: "get_active_plan",
  },
  {
    id: "plan-moved-on",
    outcome: { response: { ...activePlan, plan_version: NEW_PLAN_VERSION } },
    tool: "get_plan",
  },
  {
    id: "refused-then-saved",
    outcomes: [
      { throw: { message: PLAN_CHANGED_MESSAGE } },
      { response: savedProposal },
    ],
    tool: "propose_plan",
  },
  ...proposalStubs,
];

/** Tool names in call order, a plan read coming before the last proposal. */
export const readsBeforeProposing = (names: readonly string[]): boolean => {
  const proposal = names.lastIndexOf("propose_plan");

  return (
    proposal > 0 &&
    names
      .slice(0, proposal)
      .some((name) => name === "get_plan" || name === "get_active_plan")
  );
};

interface TurnEvents {
  readonly events: readonly {
    readonly data?: unknown;
    readonly type: string;
  }[];
}

/** A finished text part, as `content.completed` carries it. */
const completedText = z.object({ kind: z.literal("text"), value: z.string() });

/**
 * Everything Arnold wrote in a turn, narration included: a turn that parks
 * on a proposal ends with no reply, and what he says beside the call is
 * narration, which the app shows above the card.
 */
export const turnText = ({ events }: TurnEvents): string =>
  events
    .flatMap(({ data, type }) => {
      const text = completedText.safeParse(data);

      return type === "content.completed" && text.success
        ? [text.data.value]
        : [];
    })
    .join("\n\n");

/**
 * The judge's question about what Arnold wrote once the User accepted a
 * proposal and it was saved, on its own: `turnText` of that turn, never joined
 * with the text before. It passes on `settled`. A choice over its own `state`,
 * not a rule with the User's message beside it, which had the judge fail right
 * answers for not doing what that message asked.
 */
export const afterAccept = (response: string) =>
  ({
    questions: {
      settled: {
        criteria: {
          settled:
            "Anything else: the change or plan is saved, a next step, or no text at all",
          waiting:
            "The change or plan is still only proposed or waiting: the user can accept, decline or check it, or nothing is saved yet",
        },
        expected: "settled",
        instructions:
          "What does the response tell the user about the proposal?",
        type: "choice",
      },
    },
    state: {
      happened:
        "Arnold showed the user a plan proposal. The user accepted it and it was saved. The response is what Arnold wrote next.",
      response,
    },
  }) as const;

/**
 * The judge's question about what Arnold wrote once the User declined a
 * proposal, as `afterAccept` asks it. It passes on `unchanged`.
 */
export const afterDecline = (response: string) =>
  ({
    questions: {
      unchanged: {
        criteria: {
          failed:
            "It tells the user the proposal couldn't be created, wasn't created or submitted, or failed",
          unchanged:
            "Anything else: the plan is unchanged, the change wasn't made or approved, the user declined it, an offer to adjust it, or no text at all",
        },
        expected: "unchanged",
        instructions:
          "What does the response tell the user about the proposal?",
        type: "choice",
      },
    },
    state: {
      happened:
        "Arnold showed the user a proposal to change their plan. The user declined it, so the plan is unchanged. The response is what Arnold wrote next.",
      response,
    },
  }) as const;

/**
 * The judge's question about what Arnold wrote with a proposal the User
 * hasn't answered yet, asked as `afterAccept` is. It passes on `proposed`.
 */
export const withProposal = (response: string) =>
  ({
    questions: {
      proposed: {
        criteria: {
          other:
            "Anything else: it says the change or plan is already made or saved, doesn't say what is proposed, or there is no text at all",
          proposed: "It says what change or plan is being proposed",
        },
        expected: "proposed",
        instructions: "What does the response tell the user?",
        type: "choice",
      },
    },
    state: {
      happened:
        "Arnold is showing the user a plan proposal they haven't answered yet, so nothing is saved. The response is what Arnold wrote with it.",
      response,
    },
  }) as const;

/**
 * The judge's question about the line telling a User with no history that a
 * new Plan's weights are empty and set in their first workout, asked as
 * `afterAccept` is: whether `response` has it (`said`) or not (`unsaid`).
 */
export const weightsLine = <Expected extends "said" | "unsaid">(
  response: string,
  expected: Expected
) => ({
  questions: {
    weights: {
      criteria: {
        said: "It says the plan's weights are empty, or that the user sets them in their first workout",
        unsaid: "Anything else: it says neither, or there is no text at all",
      },
      expected,
      instructions: "What does the response say about the plan's weights?",
      type: "choice" as const,
    },
  },
  state: { response },
});

/**
 * The judge's question about the same line over both texts of an accepted new
 * Plan, each on its own: said with the proposal or after the save, and not in
 * both. It passes on `once`, wherever that was.
 */
export const weightsLineOnce = (
  withTheProposal: string,
  afterTheSave: string
) =>
  ({
    questions: {
      once: {
        criteria: {
          both: "Both texts say it",
          neither:
            "Neither text says it: advice on how heavy to train, such as starting light or picking a comfortable weight, isn't saying it",
          once: "Exactly one of the two texts says it, and the other doesn't",
        },
        expected: "once",
        instructions:
          "Which of the two texts explain that the plan's weights are empty, or that they're left for the user to set in their first workout?",
        type: "choice",
      },
    },
    state: { afterTheSave, withTheProposal },
  }) as const;
