import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";

import { bearerSecurity, requires } from "../auth.js";
import type { ApiEnv } from "../auth.js";
import { checkExerciseSlugs, slugRefusal } from "../library.js";
import {
  ExerciseSlug,
  errorResponse,
  Id,
  invalidRequest,
  invalidRequestResponse,
  rateLimitedResponse,
  sessionFinished,
  sessionFinishedResponse,
  timestamp,
  unauthorizedResponse,
  WeightUnit,
  RoutineCover,
  WorkoutSessionExercise,
  WorkoutSessionExerciseResponse,
} from "../schemas.js";
import type { PlanUpdateAnswer } from "../services.js";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

const Status = z.enum(["in_progress", "finished"]).openapi({
  description: "`finished` once `finished_at` is set",
});

/**
 * What `workout` says wherever it still sits beside `routine`: the same
 * Routine under its old name, until the contract of ADR 0029 removes it.
 */
const OLD_ROUTINE =
  "The same as `routine`, under its old name: read `routine` instead";

/** The Routine a Workout Session was started from, as it names it. */
const sessionRoutine = z.object({ id: Id, name: z.string() });

/**
 * An answer naming a Workout Session's Routine, with it under `workout` too,
 * its old name, until the contract of ADR 0029 removes it.
 */
const withOldRoutine = <T extends { routine: unknown }>(answer: T) => ({
  ...answer,
  workout: answer.routine,
});

// The Routine and Plan references are inline rather than named components:
// OpenAPI 3.0 can only mark an inline schema nullable.
const sessionFields = {
  finished_at: timestamp("When it was finished").nullable(),
  id: Id,
  plan: z
    .object({
      id: Id,
      name: z.string().nullable(),
    })
    .nullable()
    .openapi({
      description:
        "The Plan it was started from (shown even once that Plan is deleted), `null` without one",
    }),
  routine: sessionRoutine.nullable().openapi({
    description:
      "The Routine it was started from, `null` once that Routine is gone (deleted from its Plan, or its Plan's Routines replaced)",
  }),
  started_at: timestamp("When it was started"),
  status: Status,
  workout: sessionRoutine.nullable().openapi({ description: OLD_ROUTINE }),
};

const PersonalRecord = z
  .object({
    exercise_slug: z.string().openapi({
      description: "The Exercise slug as stored, including legacy values",
      example: "barbell-bench-press",
    }),
    kind: z.enum(["weight", "reps"]).openapi({
      description:
        "`weight`: a higher weight than any earlier result of the Exercise; `reps`: more reps at the earlier highest weight",
    }),
    reps: z.int().openapi({ example: 5 }),
    weight: z.number().openapi({
      description:
        "In the answer's `weight_unit`; 0 is a bodyweight record. Converted with every other weight when the measurement system changes",
      example: 102.5,
    }),
  })
  .openapi("PersonalRecord", {
    description:
      "A Personal record a Workout Session earned when it was finished: its best set of the Exercise beat the User's results in earlier finished Workout Sessions. Retained from then on",
  });

const TrainedExercise = z
  .object({
    exercise_slug: z.string().openapi({
      description:
        "The Exercise slug as stored, unchecked against the Library, including legacy values",
      example: "barbell-bench-press",
    }),
    set_count: z.int().min(1).openapi({
      description:
        "Its sets with positive reps in the Workout Session, added up when the Exercise is in it more than once",
      example: 4,
    }),
  })
  .openapi("TrainedExercise", {
    description:
      "An Exercise trained in a Workout Session: one with at least one set with positive reps",
  });

const WorkoutSessionSummary = z
  .object({
    ...sessionFields,
    completed_rep_count: z.int().openapi({
      description:
        "Reps completed across its logged sets; above 0 once any set has reps",
      example: 64,
    }),
    exercise_count: z.int().openapi({ example: 5 }),
    logged_set_count: z.int().openapi({
      description: "Sets with a logged result",
      example: 8,
    }),
    personal_records: z.array(PersonalRecord).openapi({
      description:
        "The Personal records it earned when it was finished, one per Exercise at most, by Exercise slug; empty for none",
    }),
    set_count: z.int().openapi({ example: 15 }),
    trained_exercises: z.array(TrainedExercise).openapi({
      description:
        "The Exercises with at least one set with positive reps, each slug once with its count of such sets, highest set count first (ties by slug); slugs as stored, unchecked against the Library; empty for none",
    }),
    volume: z.number().openapi({
      description:
        "Weight × reps over its logged sets, in the page's `weight_unit`; a set without a weight adds 0",
      example: 4250,
    }),
  })
  .openapi("WorkoutSessionSummary");

const WorkoutSessionPage = z
  .object({
    data: z.array(WorkoutSessionSummary).openapi({
      description: "The page, newest first",
    }),
    hasMore: z
      .boolean()
      .openapi({ description: "Whether more Workout Sessions follow" }),
    total: z.int().openapi({
      description: "How many Workout Sessions match, across every page",
    }),
    weight_unit: WeightUnit,
  })
  .openapi("WorkoutSessionPage");

const PreviousSet = z
  .object({
    number: z.int().min(1).openapi({
      description:
        "The set's 1-based position among the earlier Workout Session Exercise's sets, in order; it matches the set with the same position today",
      example: 1,
    }),
    reps_completed: z.int().min(1).openapi({
      description: "Repetitions done; always positive",
      example: 8,
    }),
    weight_completed: z.number().nullable().openapi({
      description:
        "In the Workout Session's `weight_unit`; `null` for bodyweight",
      example: 80.5,
    }),
  })
  .openapi("PreviousSet", {
    description:
      "What the User did in this set the last time they logged the Exercise",
  });

// A plain object, not `.extend`: an `allOf` over `WorkoutSessionExercise`
// reads to oasdiff as every field removed from the answers that had it.
const SessionExercise = z
  .object({
    ...WorkoutSessionExercise.shape,
    previous_sets: z.array(PreviousSet).openapi({
      description:
        "The Previous sets: the sets with positive reps, in order, of the first Workout Session Exercise (by `order`) with this exact `exercise_slug` in the User's most recent Workout Session that started before this one (ties by id) and has one with a set with positive reps. Plans and Workouts don't matter, and this Workout Session never counts itself. Only the first 100 sets by position count. Empty when there's no such earlier Workout Session",
    }),
  })
  .openapi("WorkoutSessionExerciseWithPreviousSets");

const WorkoutSession = z
  .object({
    ...sessionFields,
    exercises: z.array(SessionExercise).openapi({ description: "In order" }),
    personal_records: z.array(PersonalRecord).openapi({
      description:
        "The Personal records it earned when it was finished, one per Exercise at most, by Exercise slug, ordered by slug; the same ones the Workout Session's summary carries. Empty for none, and always empty while it's open. A finish answers the records that finish awarded, and a repeated finish the same ones",
    }),
    weight_unit: WeightUnit,
  })
  .openapi("WorkoutSession");

const WorkoutSessionResponse = z.object({ data: WorkoutSession });

const FinishedWorkoutSessionResponse = z.object({
  already_finished: z.boolean().openapi({
    description:
      "`true` when it was finished before this request, which then changed nothing",
  }),
  data: WorkoutSession,
});

const notFoundResponse = errorResponse(
  "`not_found`: the User has no Workout Session with this id"
);

const notFound = {
  error: { code: "not_found", message: "Workout Session not found" },
} as const;

const addExerciseRoute = createRoute({
  description:
    "Appends an Exercise, with no sets, after the last Exercise of an open Workout Session. The Exercise slug is checked against the Library first. A finished Workout Session can't change. Not idempotent: a retried request can add the Exercise twice.",
  method: "post",
  middleware: [requires("write")] as const,
  path: "/{id}/exercises",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z
            .strictObject({ exercise_slug: ExerciseSlug })
            .openapi("AddWorkoutSessionExercise"),
        },
      },
      required: true,
    },
    params: z.object({ id: Id }),
  },
  responses: {
    201: {
      content: {
        "application/json": { schema: WorkoutSessionExerciseResponse },
      },
      description: "The added Workout Session Exercise, with its sets (none)",
    },
    400: errorResponse(
      "`invalid_request`: the id isn't a uuid or the body isn't valid; `unknown_exercises`: the Library has no Exercise for the slug the message names. Nothing was written"
    ),
    401: unauthorizedResponse,
    404: notFoundResponse,
    409: sessionFinishedResponse,
    415: errorResponse("The body isn't `application/json`"),
    429: rateLimitedResponse,
    503: errorResponse(
      "`library_unavailable`: the Exercise slug couldn't be checked; nothing was written, try again"
    ),
  },
  security: bearerSecurity,
  summary: "Add an Exercise to a Workout Session",
});

/**
 * A start names its Routine as `routine_id` or, by its old name,
 * `workout_id` (ADR 0029): exactly one of the two.
 */
const StartWorkoutSessionBody = z
  .strictObject({
    routine_id: Id.optional().openapi({
      description:
        "The Routine to start, from a Plan of the User. A body sends this or `workout_id`, never both",
    }),
    workout_id: Id.optional().openapi({
      description:
        "`routine_id` under its old name: send `routine_id` instead. A body sends one of the two, never both",
    }),
  })
  .refine(
    (body) => body.routine_id === undefined || body.workout_id === undefined,
    {
      message: "Send the Routine as `routine_id` or `workout_id`, not both",
      path: ["routine_id"],
    }
  )
  .refine(
    (body) => body.routine_id !== undefined || body.workout_id !== undefined,
    {
      message:
        "Send the Routine to start as `routine_id` (or `workout_id`, its old name)",
      path: ["routine_id"],
    }
  )
  .openapi("StartWorkoutSession");

const startWorkoutSessionRoute = createRoute({
  description:
    "Starts a Workout Session for one of the User's Routines, copying its Exercises and sets in order. The Routine goes as `routine_id`, or as `workout_id`, its old name: one of the two, never both. A User has at most one open Workout Session: when this Routine's is already open, it's resumed (200) instead of a new one being created (201), so a retried start never duplicates it; when another Routine's is open (or one whose Routine is gone), the start is refused with 409 `session_in_progress`, the message naming that Routine, and nothing is written. Finish it first.",
  method: "post",
  middleware: [requires("write")] as const,
  path: "/",
  request: {
    body: {
      content: { "application/json": { schema: StartWorkoutSessionBody } },
      required: true,
    },
  },
  responses: {
    200: {
      content: { "application/json": { schema: WorkoutSessionResponse } },
      description:
        "Resumed: the Workout Session already open for this Routine, in full",
    },
    201: {
      content: { "application/json": { schema: WorkoutSessionResponse } },
      description: "Started: the new Workout Session, in full",
    },
    400: errorResponse(
      "`invalid_request`: the body isn't valid (the Routine sent as both `routine_id` and `workout_id`, or as neither, among them); nothing was written"
    ),
    401: unauthorizedResponse,
    404: errorResponse(
      "`not_found`: the User has no such Routine, or its Plan is deleted"
    ),
    409: errorResponse(
      "`session_in_progress`: another Routine's Workout Session is open, named in the message; nothing was written"
    ),
    415: errorResponse("The body isn't `application/json`"),
    429: rateLimitedResponse,
  },
  security: bearerSecurity,
  summary: "Start or resume a Workout Session",
});

const finishWorkoutSessionRoute = createRoute({
  description:
    "Finishes the Workout Session and moves its Routine to the end of its Plan's rotation (unless that Routine is gone). Finishing an already finished Workout Session changes nothing and answers `already_finished: true`, so a retried finish is harmless.",
  method: "post",
  middleware: [requires("write")] as const,
  path: "/{id}/finish",
  request: { params: z.object({ id: Id }) },
  responses: {
    200: {
      content: {
        "application/json": { schema: FinishedWorkoutSessionResponse },
      },
      description: "The finished Workout Session, in full",
    },
    400: invalidRequestResponse,
    401: unauthorizedResponse,
    404: notFoundResponse,
    429: rateLimitedResponse,
  },
  security: bearerSecurity,
  summary: "Finish a Workout Session",
});

const deleteWorkoutSessionRoute = createRoute({
  description:
    "Deletes the Workout Session with its Exercises and logged sets, for good. Idempotent: an id the User has no Workout Session with (already deleted, never existed, or another User's, which is left untouched) answers 204 too.",
  method: "delete",
  middleware: [requires("write")] as const,
  path: "/{id}",
  request: { params: z.object({ id: Id }) },
  responses: {
    204: { description: "The User has no Workout Session with this id now" },
    400: invalidRequestResponse,
    401: unauthorizedResponse,
    429: rateLimitedResponse,
  },
  security: bearerSecurity,
  summary: "Delete a Workout Session",
});

const listWorkoutSessions = createRoute({
  method: "get",
  middleware: [requires("read")] as const,
  path: "/",
  request: {
    query: z.object({
      limit: z.coerce
        .number()
        .int()
        .min(1)
        .max(MAX_LIMIT)
        .default(DEFAULT_LIMIT)
        .openapi({ description: "Page size", example: DEFAULT_LIMIT }),
      offset: z.coerce
        .number()
        .int()
        .min(0)
        .default(0)
        // coercion turns null into 0, which the generator reads as nullable:
        // a query parameter is never null, so the type is given explicitly
        .openapi({
          description: "How many Workout Sessions to skip",
          example: 0,
          minimum: 0,
          type: "integer",
        }),
      status: z
        .enum(["all", "in_progress", "finished"])
        .default("all")
        .openapi({ description: "Which Workout Sessions to list" }),
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: WorkoutSessionPage } },
      description:
        "A page of the User's Workout Sessions; an offset past the end is an empty page",
    },
    400: invalidRequestResponse,
    401: unauthorizedResponse,
    429: rateLimitedResponse,
  },
  security: bearerSecurity,
  summary: "List the User's Workout Sessions",
});

const getWorkoutSession = createRoute({
  method: "get",
  middleware: [requires("read")] as const,
  path: "/{id}",
  request: { params: z.object({ id: Id }) },
  responses: {
    200: {
      content: { "application/json": { schema: WorkoutSessionResponse } },
      description: "The Workout Session, its Exercises and sets in order",
    },
    400: invalidRequestResponse,
    401: unauthorizedResponse,
    404: notFoundResponse,
    429: rateLimitedResponse,
  },
  security: bearerSecurity,
  summary: "Get one of the User's Workout Sessions",
});

const LifetimeTotals = z
  .object({
    data: z
      .object({
        duration_seconds: z.int().openapi({
          description:
            "`finished_at − started_at` summed over the qualifying Workout Sessions, in whole seconds",
          example: 131_400,
        }),
        volume: z.number().openapi({
          description:
            "Weight × reps over the qualifying Workout Sessions' logged sets, in `weight_unit`; a set without a weight adds 0",
          example: 182_400.5,
        }),
        workout_count: z.int().openapi({
          description: "How many Workout Sessions qualify",
          example: 42,
        }),
      })
      .openapi("LifetimeTotals"),
    weight_unit: WeightUnit,
  })
  .openapi("LifetimeTotalsResponse");

const lifetimeTotalsRoute = createRoute({
  description:
    "The User's Lifetime totals: what their qualifying Workout Sessions add up to. A Workout Session qualifies once it's finished and at least one of its sets has positive reps, the same rule History's month overview and the Weekly goal count by. Zeros for a User with none. The volume is in `weight_unit`, the User's Profile's (`kg` without a Profile).",
  method: "get",
  middleware: [requires("read")] as const,
  path: "/totals",
  responses: {
    200: {
      content: { "application/json": { schema: LifetimeTotals } },
      description: "The User's Lifetime totals",
    },
    401: unauthorizedResponse,
    429: rateLimitedResponse,
  },
  security: bearerSecurity,
  summary: "Get the User's Lifetime totals",
});

const slugField = (description: string) =>
  z.string().openapi({ description, example: "barbell-bench-press" });

const PlanUpdateSet = z
  .object({
    reps: z.int().openapi({ example: 8 }),
    weight: z.number().openapi({
      description: "In `weight_unit`, as logged",
      example: 80,
    }),
  })
  .openapi("PlanUpdateSet", {
    description:
      "A set the Plan gets, its targets taken from what the User logged",
  });

const planUpdateSets = z
  .array(PlanUpdateSet)
  .openapi({ description: "In order" });

// Its members keep their old wording: oasdiff matches inline `oneOf` members by
// content, so rewording one reads as removing it and adding another.
const PlanUpdateChange = z
  .discriminatedUnion("kind", [
    z.object({
      exercise_slug: slugField("The Exercise the Workout gets in its place"),
      kind: z.literal("replace_exercise"),
      replaced_exercise_slug: slugField("The Exercise it replaces"),
      sets: planUpdateSets.openapi({
        description: "Every set of the replacement, in order",
      }),
    }),
    z.object({
      exercise_slug: slugField("The Exercise appended to the Workout"),
      kind: z.literal("add_exercise"),
      sets: planUpdateSets,
    }),
    z.object({
      exercise_slug: slugField("The Exercise removed from the Workout"),
      kind: z.literal("remove_exercise"),
    }),
    z
      .object({
        exercise_slug: slugField("The Exercise that would get more sets"),
        kind: z.literal("add_sets"),
        sets: planUpdateSets.openapi({
          description: "The sets that would be appended, in order",
        }),
      })
      .openapi({
        description:
          "Reserved, never answered: the Plan Update saves no set added to an Exercise that stays",
      }),
  ])
  .openapi("PlanUpdateChange", {
    description:
      "One change to the Routine's Exercises, by `kind`: `replace_exercise`, `add_exercise` or `remove_exercise` (`add_sets` is never answered). Exercises are Exercise slugs only: their names come from the Library",
  });

const PlanUpdateRemovedSet = z
  .object({
    reps: z.int().openapi({ example: 10 }),
    weight: z.number().openapi({
      description: "In `weight_unit`, as stored",
      example: 40,
    }),
  })
  .openapi("PlanUpdateRemovedSet", {
    description: "A set the Plan loses, by its targets",
  });

const PlanUpdateSetRemoval = z
  .object({
    exercise_slug: slugField("The Exercise that loses sets"),
    sets: z.array(PlanUpdateRemovedSet).openapi({
      description: "The Plan sets that go, in order",
    }),
  })
  .openapi("PlanUpdateSetRemoval", {
    description:
      "The sets an Exercise of the Routine would lose. Never answered: `set_removals` is always empty",
  });

/** The Routine a Plan Update changes, with its Cover. */
const planUpdateRoutine = z.object({
  cover: RoutineCover,
  id: Id,
  name: z.string(),
});

const PlanUpdate = z
  .object({
    changes: z.array(PlanUpdateChange).openapi({
      description:
        "In Routine order. None for a Workout Session still open, without a Routine, of a deleted Plan, whose Exercises can't be matched (a repeated `order`, over 50 Exercises or 100 sets of one), or whose Plan Update is already applied",
    }),
    // Inline rather than named components: OpenAPI 3.0 can only mark an
    // inline schema nullable.
    plan: z.object({ id: Id, name: z.string().nullable() }).nullable().openapi({
      description:
        "The Plan it updates, `null` when the Routine is gone or its Plan deleted",
    }),
    routine: planUpdateRoutine.nullable().openapi({
      description:
        "The Routine it updates, `null` when it's gone or its Plan deleted",
    }),
    set_removals: z.array(PlanUpdateSetRemoval).openapi({
      description:
        "Always empty: the Plan Update removes no set from an Exercise that stays",
    }),
    weight_unit: WeightUnit,
    workout: planUpdateRoutine.nullable().openapi({ description: OLD_ROUTINE }),
  })
  .openapi("PlanUpdate");

const PlanUpdateResponse = z.object({ data: PlanUpdate });

/**
 * Both Plan Update routes' query: `include_set_removals`, validated and then
 * ignored, since the Plan Update has no set removals any more.
 */
const PlanUpdateQuery = z.object({
  include_set_removals: z
    .stringbool({ case: "sensitive", falsy: ["false"], truthy: ["true"] })
    .default(false)
    .openapi({
      description:
        "Accepted and ignored: `true` and `false` answer the same, and `set_removals` is always empty. Anything else is 400 `invalid_request`",
      type: "boolean",
    }),
});

/**
 * Both Plan Update routes' answer: the Plan Update with no set removals, its
 * Routine under both names, or 404 without the Workout Session.
 */
const planUpdateAnswer = (
  c: Context<ApiEnv>,
  planUpdate: PlanUpdateAnswer | null
) =>
  planUpdate
    ? c.json(
        PlanUpdateResponse.parse({
          data: { ...withOldRoutine(planUpdate), set_removals: [] },
        }),
        200
      )
    : c.json(notFound, 404);

const previewPlanUpdateRoute = createRoute({
  description:
    "The Plan Update of a finished Workout Session: the Exercise changes it made to its Workout (Exercises replaced, added or removed; an Exercise whose every set the User removed counts as removed), which the User can save to the Plan. Writes nothing. Sets added to or removed from an Exercise that stays are never part of it: `add_sets` is never answered and `set_removals` is always empty. `include_set_removals` is accepted and ignored. A Workout Session without a Plan Update answers no changes.",
  method: "get",
  middleware: [requires("read")] as const,
  path: "/{id}/plan-update",
  request: { params: z.object({ id: Id }), query: PlanUpdateQuery },
  responses: {
    200: {
      content: { "application/json": { schema: PlanUpdateResponse } },
      description: "The Plan Update, possibly without changes",
    },
    400: invalidRequestResponse,
    401: unauthorizedResponse,
    404: notFoundResponse,
    429: rateLimitedResponse,
  },
  security: bearerSecurity,
  summary: "Preview a Workout Session's Plan Update",
});

const applyPlanUpdateRoute = createRoute({
  description:
    "Applies the Plan Update of a finished Workout Session to its Workout in one transaction (replacements, then Exercise removals renumbering the rest from 1, then added Exercises appended) and answers what it applied. Only Exercise changes are applied: no set is added to or removed from an Exercise that stays, `add_sets` is never answered and `set_removals` is always empty. `include_set_removals` is accepted and ignored. Once applied, the Workout Session has no Plan Update: a repeated or concurrent apply answers no changes and writes nothing.",
  method: "post",
  middleware: [requires("write")] as const,
  path: "/{id}/plan-update",
  request: { params: z.object({ id: Id }), query: PlanUpdateQuery },
  responses: {
    200: {
      content: { "application/json": { schema: PlanUpdateResponse } },
      description: "What was applied, possibly nothing",
    },
    400: invalidRequestResponse,
    401: unauthorizedResponse,
    404: notFoundResponse,
    429: rateLimitedResponse,
  },
  security: bearerSecurity,
  summary: "Apply a Workout Session's Plan Update",
});

export const workoutSessions = new OpenAPIHono<ApiEnv>({
  defaultHook: invalidRequest,
})
  // Before `/{id}`, which would read `totals` as a Workout Session id.
  .openapi(lifetimeTotalsRoute, async (c) => {
    const { weight_unit: weightUnit, ...totals } = await c.var
      .getServices()
      .getLifetimeTotals();

    // Parsed through the contract, so fields beyond it never go out.
    return c.json(
      LifetimeTotals.parse({ data: totals, weight_unit: weightUnit }),
      200
    );
  })
  .openapi(getWorkoutSession, async (c) => {
    const { id } = c.req.valid("param");
    const found = await c.var.getServices().getWorkoutSession(id);

    if (!found) {
      return c.json(notFound, 404);
    }

    const { value, weightUnit } = found;

    return c.json(
      WorkoutSessionResponse.parse({
        data: { ...withOldRoutine(value), weight_unit: weightUnit },
      }),
      200
    );
  })
  .openapi(startWorkoutSessionRoute, async (c) => {
    const { routine_id: routineId, workout_id: workoutId } =
      c.req.valid("json");

    // The schema lets exactly one of the two through.
    const sent = routineId ?? workoutId;

    if (sent === undefined) {
      throw new Error("A start's schema let it through without its Routine");
    }

    const { value, weightUnit } = await c.var
      .getServices()
      .startWorkoutSession(sent);

    if (value.status === "not_found") {
      return c.json(
        { error: { code: "not_found", message: "Routine not found" } },
        404
      );
    }

    if (value.status === "session_in_progress") {
      const message =
        value.routineName === null
          ? `Workout Session ${value.sessionId} is in progress; finish it before starting another`
          : `Routine "${value.routineName}" is in progress (Workout Session ${value.sessionId}); finish it before starting another`;

      return c.json({ error: { code: "session_in_progress", message } }, 409);
    }

    const body = WorkoutSessionResponse.parse({
      data: { ...withOldRoutine(value.session), weight_unit: weightUnit },
    });

    if (value.resumed) {
      return c.json(body, 200);
    }

    return c.json(body, 201);
  })
  .openapi(finishWorkoutSessionRoute, async (c) => {
    const { id } = c.req.valid("param");

    const { value, weightUnit } = await c.var
      .getServices()
      .finishWorkoutSession(id);

    if (value.status === "not_found") {
      return c.json(notFound, 404);
    }

    return c.json(
      FinishedWorkoutSessionResponse.parse({
        already_finished: value.alreadyFinished,
        data: { ...withOldRoutine(value.session), weight_unit: weightUnit },
      }),
      200
    );
  })
  .openapi(previewPlanUpdateRoute, async (c) =>
    planUpdateAnswer(
      c,
      await c.var.getServices().previewPlanUpdate(c.req.valid("param").id)
    )
  )
  .openapi(applyPlanUpdateRoute, async (c) =>
    planUpdateAnswer(
      c,
      await c.var.getServices().applyPlanUpdate(c.req.valid("param").id)
    )
  )
  .openapi(addExerciseRoute, async (c) => {
    const { id } = c.req.valid("param");
    const { exercise_slug } = c.req.valid("json");

    const refusal = slugRefusal(
      await checkExerciseSlugs({
        library: c.var.exerciseLibrary,
        slugs: [exercise_slug],
      })
    );

    if (refusal) {
      return c.json(refusal.body, refusal.status);
    }

    const { value, weightUnit } = await c.var
      .getServices()
      .addExerciseToWorkoutSession({
        exerciseSlug: exercise_slug,
        sessionId: id,
      });

    if (value.status === "not_found") {
      return c.json(notFound, 404);
    }

    if (value.status === "session_finished") {
      return c.json(sessionFinished(id, value.finishedAt), 409);
    }

    return c.json(
      WorkoutSessionExerciseResponse.parse({
        data: { ...value.exercise, weight_unit: weightUnit },
      }),
      201
    );
  })
  .openapi(deleteWorkoutSessionRoute, async (c) => {
    // Nothing deleted reads the same whether it was already deleted, never
    // existed or is another User's (RLS hides it): each answers 204, so a
    // retried delete succeeds and no id is revealed.
    await c.var.getServices().deleteWorkoutSession(c.req.valid("param").id);

    return c.body(null, 204);
  })
  .openapi(listWorkoutSessions, async (c) => {
    const options = c.req.valid("query");

    const {
      value: { sessions, total },
      weightUnit,
    } = await c.var.getServices().listWorkoutSessions(options);

    // Parsed through the contract, so fields beyond it never go out.
    return c.json(
      WorkoutSessionPage.parse({
        data: sessions.map((session) => withOldRoutine(session)),
        hasMore: options.offset + sessions.length < total,
        total,
        weight_unit: weightUnit,
      }),
      200
    );
  });
