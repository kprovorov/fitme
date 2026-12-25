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
  timestamp,
  unauthorizedResponse,
  WeightUnit,
} from "../schemas.js";
import type { PlanUpdateAnswer } from "../services.js";
import type { WorkoutFamily } from "../workout-families.js";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

const Status = z.enum(["in_progress", "finished"]).openapi({
  description: "`finished` once `finished_at` is set",
});

/** The Routine a Workout was started from, as it names it. */
const workoutRoutine = z.object({ id: Id, name: z.string() });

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
      "A Personal record a Workout earned when it was finished: its best set of the Exercise beat the User's results in earlier finished Workouts. Retained from then on",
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
        "Its sets with positive reps in the Workout, added up when the Exercise is in it more than once",
      example: 4,
    }),
  })
  .openapi("TrainedExercise", {
    description:
      "An Exercise trained in a Workout: one with at least one set with positive reps",
  });

const PreviousSet = z
  .object({
    number: z.int().min(1).openapi({
      description:
        "The set's 1-based position among the earlier Workout Exercise's sets, in order; it matches the set with the same position today",
      example: 1,
    }),
    reps_completed: z.int().min(1).openapi({
      description: "Repetitions done; always positive",
      example: 8,
    }),
    weight_completed: z.number().nullable().openapi({
      description: "In the Workout's `weight_unit`; `null` for bodyweight",
      example: 80.5,
    }),
  })
  .openapi("PreviousSet", {
    description:
      "What the User did in this set the last time they logged the Exercise",
  });

const LifetimeTotals = z
  .object({
    data: z
      .object({
        duration_seconds: z.int().openapi({
          description:
            "`finished_at − started_at` summed over the qualifying Workouts, in whole seconds",
          example: 131_400,
        }),
        volume: z.number().openapi({
          description:
            "Weight × reps over the qualifying Workouts' logged sets, in `weight_unit`; a set without a weight adds 0",
          example: 182_400.5,
        }),
        workout_count: z.int().openapi({
          description: "How many Workouts qualify",
          example: 42,
        }),
      })
      .openapi("LifetimeTotals"),
    weight_unit: WeightUnit,
  })
  .openapi("LifetimeTotalsResponse");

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

// Named components: oasdiff matches inline `oneOf` members by content, so there
// a reworded description reads as one member removed and another added.
const PlanUpdateReplacedExercise = z
  .object({
    exercise_slug: slugField("The Exercise the Routine gets in its place"),
    kind: z.literal("replace_exercise"),
    replaced_exercise_slug: slugField("The Exercise it replaces"),
    sets: planUpdateSets.openapi({
      description: "Every set of the replacement, in order",
    }),
  })
  .openapi("PlanUpdateReplacedExercise");

const PlanUpdateAddedExercise = z
  .object({
    exercise_slug: slugField("The Exercise appended to the Routine"),
    kind: z.literal("add_exercise"),
    sets: planUpdateSets,
  })
  .openapi("PlanUpdateAddedExercise");

const PlanUpdateRemovedExercise = z
  .object({
    exercise_slug: slugField("The Exercise removed from the Routine"),
    kind: z.literal("remove_exercise"),
  })
  .openapi("PlanUpdateRemovedExercise");

const PlanUpdateChange = z
  .discriminatedUnion("kind", [
    PlanUpdateReplacedExercise,
    PlanUpdateAddedExercise,
    PlanUpdateRemovedExercise,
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

/** The Routine a Plan Update changes. */
const planUpdateRoutine = z.object({
  id: Id,
  name: z.string(),
});

const PlanUpdate = z
  .object({
    changes: z.array(PlanUpdateChange).openapi({
      description:
        "In Routine order. None for a Workout still open, without a Routine, of a deleted Plan, whose Exercises can't be matched (a repeated `order`, over 50 Exercises or 100 sets of one), or whose Plan Update is already applied",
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

/** The components of a family of paths, named for what it calls a Workout. */
const componentsOf = ({ component, noun, WorkoutExercise }: WorkoutFamily) => {
  // The Routine and Plan references are inline rather than named components:
  // OpenAPI 3.0 can only mark an inline schema nullable.
  const workoutFields = {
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
    routine: workoutRoutine.nullable().openapi({
      description:
        "The Routine it was started from, `null` once that Routine is gone (deleted from its Plan, or its Plan's Routines replaced)",
    }),
    started_at: timestamp("When it was started"),
    status: Status,
  };

  const WorkoutSummary = z
    .object({
      ...workoutFields,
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
    .openapi(`${component}Summary`);

  const WorkoutPage = z
    .object({
      data: z.array(WorkoutSummary).openapi({
        description: "The page, newest first",
      }),
      hasMore: z
        .boolean()
        .openapi({ description: `Whether more ${noun}s follow` }),
      total: z.int().openapi({
        description: `How many ${noun}s match, across every page`,
      }),
      weight_unit: WeightUnit,
    })
    .openapi(`${component}Page`);

  // A plain object, not `.extend`: an `allOf` over `WorkoutExercise`
  // reads to oasdiff as every field removed from the answers that had it.
  const ExerciseInWorkout = z
    .object({
      ...WorkoutExercise.shape,
      previous_sets: z.array(PreviousSet).openapi({
        description: `The Previous sets: the sets with positive reps, in order, of the first ${noun} Exercise (by \`order\`) with this exact \`exercise_slug\` in the User's most recent ${noun} that started before this one (ties by id) and has one with a set with positive reps. Plans and Routines don't matter, and this ${noun} never counts itself. Only the first 100 sets by position count. Empty when there's no such earlier ${noun}`,
      }),
    })
    .openapi(`${component}ExerciseWithPreviousSets`);

  const Workout = z
    .object({
      ...workoutFields,
      exercises: z
        .array(ExerciseInWorkout)
        .openapi({ description: "In order" }),
      personal_records: z.array(PersonalRecord).openapi({
        description: `The Personal records it earned when it was finished, one per Exercise at most, by Exercise slug, ordered by slug; the same ones the ${noun}'s summary carries. Empty for none, and always empty while it's open. A finish answers the records that finish awarded, and a repeated finish the same ones`,
      }),
      weight_unit: WeightUnit,
    })
    .openapi(component);

  const WorkoutResponse = z.object({ data: Workout });

  const FinishedWorkoutResponse = z.object({
    already_finished: z.boolean().openapi({
      description:
        "`true` when it was finished before this request, which then changed nothing",
    }),
    data: Workout,
  });

  return { FinishedWorkoutResponse, WorkoutPage, WorkoutResponse };
};

/**
 * The routes of a family of paths (ADR 0036): `/v1/workouts`, and
 * `/v1/workout-sessions` until it's removed. Both run the same handlers over
 * the same services and differ only in the family's names.
 */
export const workoutRoutes = (family: WorkoutFamily) => {
  const {
    component,
    describing,
    finishedError,
    finishedResponse,
    inProgress,
    noun,
    WorkoutExerciseResponse,
  } = family;

  const described = describing("workouts");

  const { FinishedWorkoutResponse, WorkoutPage, WorkoutResponse } =
    componentsOf(family);

  const notFoundResponse = errorResponse(
    `\`not_found\`: the User has no ${noun} with this id`
  );

  const notFound = {
    error: { code: "not_found", message: `${noun} not found` },
  } as const;

  const addExerciseRoute = createRoute({
    ...described(
      "POST /{id}/exercises",
      `Appends an Exercise, with no sets, after the last Exercise of an open ${noun}. The Exercise slug is checked against the Library first. A finished ${noun} can't change. Not idempotent: a retried request can add the Exercise twice.`,
      { differs: "finished" }
    ),
    method: "post",
    middleware: [requires("write")] as const,
    path: "/{id}/exercises",
    request: {
      body: {
        content: {
          "application/json": {
            schema: z
              .strictObject({ exercise_slug: ExerciseSlug })
              .openapi(`Add${component}Exercise`),
          },
        },
        required: true,
      },
      params: z.object({ id: Id }),
    },
    responses: {
      201: {
        content: {
          "application/json": { schema: WorkoutExerciseResponse },
        },
        description: `The added ${noun} Exercise, with its sets (none)`,
      },
      400: errorResponse(
        "`invalid_request`: the id isn't a uuid or the body isn't valid; `unknown_exercises`: the Library has no Exercise for the slug the message names. Nothing was written"
      ),
      401: unauthorizedResponse,
      404: notFoundResponse,
      409: finishedResponse,
      415: errorResponse("The body isn't `application/json`"),
      429: rateLimitedResponse,
      503: errorResponse(
        "`library_unavailable`: the Exercise slug couldn't be checked; nothing was written, try again"
      ),
    },
    security: bearerSecurity,
    summary: `Add an Exercise to a ${noun}`,
  });

  const StartWorkoutBody = z
    .strictObject({
      routine_id: Id.openapi({
        description: "The Routine to start, from a Plan of the User",
      }),
    })
    .openapi(`Start${component}`);

  const startWorkoutRoute = createRoute({
    ...described(
      "POST",
      `Starts a ${noun} for one of the User's Routines, copying its Exercises and sets in order. A User has at most one open ${noun}: when this Routine's is already open, it's resumed (200) instead of a new one being created (201), so a retried start never duplicates it; when another Routine's is open (or one whose Routine is gone), the start is refused with 409 \`${inProgress}\`, the message naming that Routine, and nothing is written. Finish it first.`,
      { differs: "inProgress" }
    ),
    method: "post",
    middleware: [requires("write")] as const,
    path: "/",
    request: {
      body: {
        content: { "application/json": { schema: StartWorkoutBody } },
        required: true,
      },
    },
    responses: {
      200: {
        content: { "application/json": { schema: WorkoutResponse } },
        description: `Resumed: the ${noun} already open for this Routine, in full`,
      },
      201: {
        content: { "application/json": { schema: WorkoutResponse } },
        description: `Started: the new ${noun}, in full`,
      },
      400: errorResponse(
        "`invalid_request`: the body isn't valid; nothing was written"
      ),
      401: unauthorizedResponse,
      404: errorResponse(
        "`not_found`: the User has no such Routine, or its Plan is deleted"
      ),
      409: errorResponse(
        `\`${inProgress}\`: another Routine's ${noun} is open, named in the message; nothing was written`
      ),
      415: errorResponse("The body isn't `application/json`"),
      429: rateLimitedResponse,
    },
    security: bearerSecurity,
    summary: `Start or resume a ${noun}`,
  });

  const finishWorkoutRoute = createRoute({
    ...described(
      "POST /{id}/finish",
      `Finishes the ${noun} and moves its Routine to the end of its Plan's rotation (unless that Routine is gone). Finishing an already finished ${noun} changes nothing and answers \`already_finished: true\`, so a retried finish is harmless.`
    ),
    method: "post",
    middleware: [requires("write")] as const,
    path: "/{id}/finish",
    request: { params: z.object({ id: Id }) },
    responses: {
      200: {
        content: {
          "application/json": { schema: FinishedWorkoutResponse },
        },
        description: `The finished ${noun}, in full`,
      },
      400: invalidRequestResponse,
      401: unauthorizedResponse,
      404: notFoundResponse,
      429: rateLimitedResponse,
    },
    security: bearerSecurity,
    summary: `Finish a ${noun}`,
  });

  const deleteWorkoutRoute = createRoute({
    ...described(
      "DELETE /{id}",
      `Deletes the ${noun} with its Exercises and logged sets, for good. Idempotent: an id the User has no ${noun} with (already deleted, never existed, or another User's, which is left untouched) answers 204 too.`
    ),
    method: "delete",
    middleware: [requires("write")] as const,
    path: "/{id}",
    request: { params: z.object({ id: Id }) },
    responses: {
      204: { description: `The User has no ${noun} with this id now` },
      400: invalidRequestResponse,
      401: unauthorizedResponse,
      429: rateLimitedResponse,
    },
    security: bearerSecurity,
    summary: `Delete a ${noun}`,
  });

  const listWorkoutsRoute = createRoute({
    ...described("GET"),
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
            description: `How many ${noun}s to skip`,
            example: 0,
            minimum: 0,
            type: "integer",
          }),
        status: z
          .enum(["all", "in_progress", "finished"])
          .default("all")
          .openapi({ description: `Which ${noun}s to list` }),
      }),
    },
    responses: {
      200: {
        content: { "application/json": { schema: WorkoutPage } },
        description: `A page of the User's ${noun}s; an offset past the end is an empty page`,
      },
      400: invalidRequestResponse,
      401: unauthorizedResponse,
      429: rateLimitedResponse,
    },
    security: bearerSecurity,
    summary: `List the User's ${noun}s`,
  });

  const getWorkoutRoute = createRoute({
    ...described("GET /{id}"),
    method: "get",
    middleware: [requires("read")] as const,
    path: "/{id}",
    request: { params: z.object({ id: Id }) },
    responses: {
      200: {
        content: { "application/json": { schema: WorkoutResponse } },
        description: `The ${noun}, its Exercises and sets in order`,
      },
      400: invalidRequestResponse,
      401: unauthorizedResponse,
      404: notFoundResponse,
      429: rateLimitedResponse,
    },
    security: bearerSecurity,
    summary: `Get one of the User's ${noun}s`,
  });

  const lifetimeTotalsRoute = createRoute({
    ...described(
      "GET /totals",
      `The User's Lifetime totals: what their qualifying ${noun}s add up to. A ${noun} qualifies once it's finished and at least one of its sets has positive reps, the same rule History's month overview and the Weekly goal count by. Zeros for a User with none. The volume is in \`weight_unit\`, the User's Profile's (\`kg\` without a Profile).`
    ),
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

  /**
   * Both Plan Update routes' answer: the Plan Update with no set removals, or
   * 404 without the Workout.
   */
  const planUpdateAnswer = (
    c: Context<ApiEnv>,
    planUpdate: PlanUpdateAnswer | null
  ) =>
    planUpdate
      ? c.json(
          PlanUpdateResponse.parse({
            data: { ...planUpdate, set_removals: [] },
          }),
          200
        )
      : c.json(notFound, 404);

  const previewPlanUpdateRoute = createRoute({
    ...described(
      "GET /{id}/plan-update",
      `The Plan Update of a finished ${noun}: the Exercise changes it made to its Routine (Exercises replaced, added or removed; an Exercise whose every set the User removed counts as removed), which the User can save to the Plan. Writes nothing. Sets added to or removed from an Exercise that stays are never part of it: \`add_sets\` is never answered and \`set_removals\` is always empty. \`include_set_removals\` is accepted and ignored. A ${noun} without a Plan Update answers no changes.`
    ),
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
    summary: `Preview a ${noun}'s Plan Update`,
  });

  const applyPlanUpdateRoute = createRoute({
    ...described(
      "POST /{id}/plan-update",
      `Applies the Plan Update of a finished ${noun} to its Routine in one transaction (replacements, then Exercise removals renumbering the rest from 1, then added Exercises appended) and answers what it applied. Only Exercise changes are applied: no set is added to or removed from an Exercise that stays, \`add_sets\` is never answered and \`set_removals\` is always empty. \`include_set_removals\` is accepted and ignored. Once applied, the ${noun} has no Plan Update: a repeated or concurrent apply answers no changes and writes nothing.`
    ),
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
    summary: `Apply a ${noun}'s Plan Update`,
  });

  return (
    new OpenAPIHono<ApiEnv>({
      defaultHook: invalidRequest,
    })
      // Before `/{id}`, which would read `totals` as a Workout id.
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
      .openapi(getWorkoutRoute, async (c) => {
        const { id } = c.req.valid("param");
        const found = await c.var.getServices().getWorkout(id);

        if (!found) {
          return c.json(notFound, 404);
        }

        const { value, weightUnit } = found;

        return c.json(
          WorkoutResponse.parse({
            data: { ...value, weight_unit: weightUnit },
          }),
          200
        );
      })
      .openapi(startWorkoutRoute, async (c) => {
        const { value, weightUnit } = await c.var
          .getServices()
          .startWorkout(c.req.valid("json").routine_id);

        if (value.status === "not_found") {
          return c.json(
            { error: { code: "not_found", message: "Routine not found" } },
            404
          );
        }

        if (value.status === "workout_in_progress") {
          const message =
            value.routineName === null
              ? `${noun} ${value.workoutId} is in progress; finish it before starting another`
              : `Routine "${value.routineName}" is in progress (${noun} ${value.workoutId}); finish it before starting another`;

          return c.json({ error: { code: inProgress, message } }, 409);
        }

        const body = WorkoutResponse.parse({
          data: { ...value.workout, weight_unit: weightUnit },
        });

        if (value.resumed) {
          return c.json(body, 200);
        }

        return c.json(body, 201);
      })
      .openapi(finishWorkoutRoute, async (c) => {
        const { id } = c.req.valid("param");

        const { value, weightUnit } = await c.var
          .getServices()
          .finishWorkout(id);

        if (value.status === "not_found") {
          return c.json(notFound, 404);
        }

        return c.json(
          FinishedWorkoutResponse.parse({
            already_finished: value.alreadyFinished,
            data: { ...value.workout, weight_unit: weightUnit },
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
          .addExerciseToWorkout({
            exerciseSlug: exercise_slug,
            workoutId: id,
          });

        if (value.status === "not_found") {
          return c.json(notFound, 404);
        }

        if (value.status === "workout_finished") {
          return c.json(finishedError(id, value.finishedAt), 409);
        }

        return c.json(
          WorkoutExerciseResponse.parse({
            data: { ...value.exercise, weight_unit: weightUnit },
          }),
          201
        );
      })
      .openapi(deleteWorkoutRoute, async (c) => {
        // Nothing deleted reads the same whether it was already deleted, never
        // existed or is another User's (RLS hides it): each answers 204, so a
        // retried delete succeeds and no id is revealed.
        await c.var.getServices().deleteWorkout(c.req.valid("param").id);

        return c.body(null, 204);
      })
      .openapi(listWorkoutsRoute, async (c) => {
        const options = c.req.valid("query");

        const {
          value: { workouts, total },
          weightUnit,
        } = await c.var.getServices().listWorkouts(options);

        // Parsed through the contract, so fields beyond it never go out.
        return c.json(
          WorkoutPage.parse({
            data: workouts,
            hasMore: options.offset + workouts.length < total,
            total,
            weight_unit: weightUnit,
          }),
          200
        );
      })
  );
};
