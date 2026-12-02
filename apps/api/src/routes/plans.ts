import { experienceLevels, goals, places } from "@fitme/core";
import {
  MAX_EXERCISES_PER_ROUTINE,
  MAX_FREQUENCY,
  MAX_PLAN_NAME_LENGTH,
  MAX_PLAN_TEXT_LENGTH,
  MAX_REPS,
  MAX_REST_SECONDS,
  MAX_ROUTINES_PER_PLAN,
  MAX_SETS_PER_EXERCISE,
  MAX_WEIGHT,
  MAX_WORKOUT_DURATION_MINUTES,
  MIN_FREQUENCY,
} from "@fitme/core/limits";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";

import { bearerSecurity, requires } from "../auth.js";
import type { ApiEnv } from "../auth.js";
import {
  checkSlugsAndPickCovers,
  checkSlugsForCovers,
  refusalOf,
} from "../library.js";
import {
  ExerciseSlug,
  errorResponse,
  Id,
  invalidRequest,
  rateLimitedResponse,
  unauthorizedResponse,
  RoutineCover,
  WEIGHT_STEP,
  WeightUnit,
} from "../schemas.js";
import type { ListedPlan, PlanInFull, Weighed } from "../services.js";

/**
 * What a write says about one of the four details a Plan may leave unset
 * (ADR 0017). It says only what holds on every write: `null` is no detail at
 * all. What leaving the field out means differs by route (unset on `POST`,
 * cleared on `PUT`, unchanged on `PATCH`), so each route's own description
 * says it.
 */
const UNSET_DETAIL = "Optional: `null` is no detail at all";

/**
 * What `workouts` says wherever it still sits beside `routines`: the same
 * list under its old name, until the contract of ADR 0029 removes it.
 */
const OLD_ROUTINES =
  "The same list as `routines`, under its old name: read `routines` instead";

/** A Plan's own columns, shared by the summary and the Plan in full. */
const planColumns = {
  created_at: z.string().nullable().openapi({
    description: "ISO 8601",
    example: "2026-10-20T09:00:00+00:00",
  }),
  description: z
    .string()
    .nullable()
    .openapi({ example: "Three full-body days" }),
  experience_level: z.string().nullable().openapi({
    description:
      "`beginner`, `intermediate` or `advanced`, `null` when the Plan has none",
    example: "intermediate",
  }),
  frequency: z.number().int().openapi({
    description: "Workouts a week",
    example: 3,
  }),
  goal: z.string().nullable().openapi({
    description: "`null` when the Plan has none",
    example: "build_muscle",
  }),
  id: z.uuid(),
  is_active: z.boolean().openapi({
    description: "The User's active Plan; at most one is",
  }),
  name: z.string().nullable().openapi({ example: "Full body" }),
  note: z.string().nullable(),
  place: z.string().nullable().openapi({
    description: "`gym` or `home`, `null` when the Plan has none",
    example: "gym",
  }),
  updated_at: z.string().nullable().openapi({
    description: "ISO 8601",
    example: "2026-10-21T09:00:00+00:00",
  }),
  workout_duration: z.number().int().nullable().openapi({
    description: "Minutes, `null` when the Plan has none",
    example: 60,
  }),
};

/** A Routine's place in its Plan's rotation. */
const rotationOrder = z.number().int().openapi({
  description: "Position in the rotation: 1 is up next",
  example: 1,
});

/** A Routine in a Plan summary: its Exercises are only counted. */
const routineSummaryFields = {
  cover: RoutineCover,
  exercise_count: z.number().int().openapi({ example: 5 }),
  id: z.uuid(),
  name: z.string().openapi({ example: "Day A" }),
  order: rotationOrder,
};

const RoutineSummary = z.object(routineSummaryFields).openapi("RoutineSummary");

/** `RoutineSummary` under its old name, the items of the old `workouts`. */
const WorkoutSummary = z
  .object(routineSummaryFields)
  .openapi("WorkoutSummary", { description: "A `RoutineSummary`" });

const PlanSummary = z
  .object({
    ...planColumns,
    routines: z.array(RoutineSummary).openapi({
      description:
        "The Plan's Routines in rotation order: the first is up next",
    }),
    workouts: z.array(WorkoutSummary).openapi({ description: OLD_ROUTINES }),
  })
  .openapi("PlanSummary");

const PlanListResponse = z.object({
  data: z.array(PlanSummary).openapi({
    description: "The User's Plans, newest first",
  }),
});

const listPlans = createRoute({
  method: "get",
  middleware: [requires("read")] as const,
  path: "/",
  responses: {
    200: {
      content: { "application/json": { schema: PlanListResponse } },
      description: "Every Plan of the User, newest first (not paged)",
    },
    401: unauthorizedResponse,
    429: rateLimitedResponse,
  },
  security: bearerSecurity,
  summary: "List the User's Plans",
});

const PlanSet = z
  .object({
    id: z.uuid(),
    order: z.number().int().openapi({ example: 1 }),
    reps_recommended: z.number().int().openapi({ example: 8 }),
    rest_recommended: z.number().int().openapi({
      description: "Seconds",
      example: 120,
    }),
    weight_recommended: z.number().openapi({
      description: "In the response's `weight_unit`",
      example: 80.5,
    }),
  })
  .openapi("PlanSet");

const PlanExercise = z
  .object({
    exercise_slug: z.string().openapi({
      description:
        "The Library's key for the Exercise; its name, muscle groups and media come from the Library API",
      example: "barbell-back-squat",
    }),
    id: z.uuid(),
    order: z.number().int().openapi({ example: 1 }),
    sets: z.array(PlanSet).openapi({ description: "In order" }),
  })
  .openapi("PlanExercise");

/** A Routine of a Plan in full, with its Exercises and sets. */
const planRoutineFields = {
  cover: RoutineCover,
  description: z.string().openapi({ example: "Legs and pulls" }),
  exercises: z.array(PlanExercise).openapi({ description: "In order" }),
  id: z.uuid(),
  name: z.string().openapi({ example: "Day A" }),
  order: rotationOrder,
};

const PlanRoutine = z.object(planRoutineFields).openapi("PlanRoutine");

/** `PlanRoutine` under its old name, the items of the old `workouts`. */
const PlanWorkout = z
  .object(planRoutineFields)
  .openapi("PlanWorkout", { description: "A `PlanRoutine`" });

/** A Plan in full, with the unit its weights are in. */
const planFields = {
  ...planColumns,
  routines: z.array(PlanRoutine).openapi({
    description: "The Plan's Routines in rotation order: the first is up next",
  }),
  weight_unit: WeightUnit,
  workouts: z.array(PlanWorkout).openapi({ description: OLD_ROUTINES }),
};

const Plan = z.object(planFields).openapi("Plan");

const PlanResponse = z.object({ data: Plan });

const ActivePlanResponse = z.object({
  // Inline rather than the named Plan: OpenAPI 3.0 can only mark an inline
  // schema nullable (a nullable $ref would make every use of it nullable).
  data: z.object(planFields).nullable().openapi({
    description: "The User's active Plan, `null` without one",
  }),
});

/**
 * A Plan read in full, with the unit its weights are in: its Routines under
 * `routines` and, until the contract of ADR 0029, under `workouts` too.
 */
const planData = ({ value, weightUnit }: Weighed<PlanInFull>) => ({
  ...value,
  weight_unit: weightUnit,
  workouts: value.routines,
});

/** A Plan summary, its Routines under both names as `planData` puts them. */
const listedPlanData = (plan: ListedPlan) => ({
  ...plan,
  workouts: plan.routines,
});

const getActivePlan = createRoute({
  method: "get",
  middleware: [requires("read")] as const,
  path: "/active",
  responses: {
    200: {
      content: { "application/json": { schema: ActivePlanResponse } },
      description: "The User's active Plan in full, or `null` without one",
    },
    401: unauthorizedResponse,
    429: rateLimitedResponse,
  },
  security: bearerSecurity,
  summary: "Get the User's active Plan",
});

/** The documented 404 of a route addressing a Plan the User has no live copy of. */
const planNotFoundResponse = errorResponse(
  "`not_found`: no such Plan, it was deleted, or it isn't the User's"
);

const getPlan = createRoute({
  method: "get",
  middleware: [requires("read")] as const,
  path: "/{id}",
  request: {
    params: z.object({
      id: z.uuid().openapi({ param: { in: "path", name: "id" } }),
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: PlanResponse } },
      description:
        "The Plan in full: its Routines, their Exercises and sets, each in order",
    },
    400: errorResponse("`invalid_request`: the id isn't a uuid"),
    401: unauthorizedResponse,
    404: planNotFoundResponse,
    429: rateLimitedResponse,
  },
  security: bearerSecurity,
  summary: "Get one of the User's Plans",
});

/** A set's targets, as a Plan write takes them. */
const planSetFields = {
  reps_recommended: z.number().int().min(1).max(MAX_REPS).openapi({
    example: 8,
  }),
  rest_recommended: z.number().int().min(0).max(MAX_REST_SECONDS).openapi({
    description: "Seconds",
    example: 120,
  }),
  weight_recommended: z
    .number()
    .min(0)
    .max(MAX_WEIGHT)
    .multipleOf(WEIGHT_STEP)
    .openapi({
      description:
        "In the User's weight unit (`kg` for metric, `lbs` for us and uk), as stored; at most 2 decimals. 0 for bodyweight",
      example: 80.5,
    }),
};

const NewPlanSet = z.strictObject(planSetFields).openapi("NewPlanSet");

/** A Plan write's sets, in the order they are performed. */
const setsOf = <T extends z.ZodType>(set: T) =>
  z
    .array(set)
    .min(1)
    .max(MAX_SETS_PER_EXERCISE)
    .openapi({ description: "In the order they are performed" });

const NewPlanExercise = z
  .strictObject({ exercise_slug: ExerciseSlug, sets: setsOf(NewPlanSet) })
  .openapi("NewPlanExercise");

/** A Routine's description, as a Plan write takes it. */
const routineDescription = z
  .string()
  .max(MAX_PLAN_TEXT_LENGTH)
  .openapi({ example: "Legs and pulls" });

/** A Routine's name, as a Plan write takes it. */
const routineName = z
  .string()
  .trim()
  .min(1)
  .max(MAX_PLAN_NAME_LENGTH)
  .openapi({ example: "Day A" });

/** A Routine's Exercises, in the order they are performed. */
const exercisesOf = <T extends z.ZodType>(exercise: T) =>
  z
    .array(exercise)
    .min(1)
    .max(MAX_EXERCISES_PER_ROUTINE)
    .openapi({ description: "In the order they are performed" });

/** A new Routine, as a create or a replacement sends it. */
const newPlanRoutineFields = {
  description: routineDescription,
  exercises: exercisesOf(NewPlanExercise),
  name: routineName,
};

const NewPlanRoutine = z
  .strictObject(newPlanRoutineFields)
  .openapi("NewPlanRoutine");

/** `NewPlanRoutine` under its old name, the items of the old `workouts`. */
const NewPlanWorkout = z
  .strictObject(newPlanRoutineFields)
  .openapi("NewPlanWorkout", { description: "A `NewPlanRoutine`" });

/** What a write's `routines` says: every Routine of the Plan, in order. */
const ROUTINES_SENT =
  "Every Routine of the Plan, in rotation order: the first is up next. Every `order` comes from the array positions";

/**
 * What a write's `workouts` says: `routines` under its old name, until the
 * contract of ADR 0029 removes it.
 */
const OLD_ROUTINES_SENT =
  "`routines` under its old name: send `routines` instead. A body sends one of the two, never both";

/** Every Routine of a Plan, as a write sends them. */
const routinesOf = <T extends z.ZodType>(routine: T, description: string) =>
  z.array(routine).min(1).max(MAX_ROUTINES_PER_PLAN).openapi({ description });

/**
 * A Plan write's Routines come under `routines` or, by their old name,
 * `workouts` (ADR 0029): exactly one of the two.
 */
const routinesUnderOneName = <
  S extends z.ZodType<{ routines?: unknown; workouts?: unknown }>,
>(
  schema: S
) =>
  schema
    .refine(
      (body) => body.routines === undefined || body.workouts === undefined,
      {
        message:
          "Send the Plan's Routines under `routines` or `workouts`, not both",
        path: ["routines"],
      }
    )
    .refine(
      (body) => body.routines !== undefined || body.workouts !== undefined,
      {
        message:
          "Send the Plan's Routines under `routines` (or `workouts`, their old name)",
        path: ["routines"],
      }
    );

/**
 * The Routines a write sent, whichever name it used: its schema lets exactly
 * one of the two through.
 */
const sentRoutines = <R>({
  routines,
  workouts,
}: {
  routines?: R[] | undefined;
  workouts?: R[] | undefined;
}): R[] => {
  const sent = routines ?? workouts;

  if (sent === undefined) {
    throw new Error("A Plan write's schema let it through without Routines");
  }

  return sent;
};

/**
 * A Plan's metadata as a write takes it (create, or change on its own). Only
 * the name and the frequency are required: a Plan's goal, place, experience
 * level and Workout duration are optional (ADR 0017), so a write may leave one
 * out or send it as `null`, and the Plan then has none.
 */
const planMetadataFields = {
  description: z
    .string()
    .max(MAX_PLAN_TEXT_LENGTH)
    .openapi({ example: "Three full-body days" }),
  experience_level: z
    .enum(experienceLevels)
    .nullable()
    .optional()
    .openapi({ description: UNSET_DETAIL }),
  frequency: z.number().int().min(MIN_FREQUENCY).max(MAX_FREQUENCY).openapi({
    description: "Workouts a week",
    example: 3,
  }),
  goal: z.enum(goals).nullable().optional().openapi({
    description: UNSET_DETAIL,
  }),
  name: z
    .string()
    .trim()
    .min(1)
    .max(MAX_PLAN_NAME_LENGTH)
    .openapi({ example: "Full body" }),
  note: z.string().max(MAX_PLAN_TEXT_LENGTH).nullable().optional(),
  place: z.enum(places).nullable().optional().openapi({
    description: UNSET_DETAIL,
  }),
  workout_duration: z
    .number()
    .int()
    .min(1)
    .max(MAX_WORKOUT_DURATION_MINUTES)
    .nullable()
    .optional()
    .openapi({ description: `Minutes. ${UNSET_DETAIL}`, example: 60 }),
};

const NewPlanBody = routinesUnderOneName(
  z.strictObject({
    activate: z.boolean().default(true).openapi({
      description:
        "Make it the User's active Plan, every other Plan inactive. With `false` it's created inactive and the active Plan stays",
    }),
    ...planMetadataFields,
    routines: routinesOf(NewPlanRoutine, ROUTINES_SENT).optional(),
    workouts: routinesOf(NewPlanWorkout, OLD_ROUTINES_SENT).optional(),
  })
).openapi("NewPlan");

const createPlanRoute = createRoute({
  description:
    "Creates the Plan with its Routines, Exercises and sets in one transaction: nothing is saved unless all of it is. `goal`, `place`, `experience_level` and `workout_duration` are optional: one left out (or sent as `null`) is unset on the Plan, which answers it as `null` ever after. Everything else (`name`, `frequency`, `description` and the Routines) is required. The Routines go under `routines`, or under `workouts`, their old name: one of the two, never both. Every Exercise slug is checked against the Library first. The server gives each Routine its `cover`, a Library Cover suiting the muscle group its Exercises train most, different for each Routine while the Library has enough (`null` when it has none); a request can't choose one. By default the new Plan becomes the User's active one and every other Plan goes inactive. Not idempotent: a retried request can create a second Plan.",
  method: "post",
  middleware: [requires("write")] as const,
  path: "/",
  request: {
    body: {
      content: { "application/json": { schema: NewPlanBody } },
      required: true,
    },
  },
  responses: {
    201: {
      content: { "application/json": { schema: PlanResponse } },
      description: "The created Plan in full",
    },
    400: errorResponse(
      "`invalid_request`: the Plan isn't valid (its Routines sent under both `routines` and `workouts`, or under neither, among them); `unknown_exercises`: the Library has no Exercise for the slugs the message names. Nothing was saved"
    ),
    401: unauthorizedResponse,
    415: errorResponse("The body isn't `application/json`"),
    429: rateLimitedResponse,
    503: errorResponse(
      "`library_unavailable`: the Exercise slugs couldn't be checked or the Covers couldn't be read; nothing was saved, try again"
    ),
  },
  security: bearerSecurity,
  summary: "Create a Plan",
});

// The route keeps its old field: it's removed, not renamed, at the contract
// of ADR 0029, since the whole-Plan save does what it does.
const ReplaceRoutinesBody = z
  .strictObject({
    workouts: routinesOf(NewPlanWorkout, ROUTINES_SENT),
  })
  .openapi("ReplacePlanWorkouts");

const replaceRoutinesRoute = createRoute({
  description:
    "Replaces every Routine of the Plan with the sent list (`workouts`), in one transaction: nothing changes unless all of it is saved. **Every Routine gets a new id**, the old ones are gone: past Workout Sessions keep their logged sets but lose the link to their old Routine. The Plan's details and whether it's active don't change (only its `updated_at` moves). Every Exercise slug is checked against the Library first. The server gives each new Routine a fresh `cover`, as creating a Plan does; a request can't choose one. `PUT /v1/plans/{id}` saves the whole Plan, keeping the Routines it's sent with.",
  method: "put",
  middleware: [requires("write")] as const,
  path: "/{id}/workouts",
  request: {
    body: {
      content: { "application/json": { schema: ReplaceRoutinesBody } },
      required: true,
    },
    params: z.object({
      id: z.uuid().openapi({ param: { in: "path", name: "id" } }),
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: PlanResponse } },
      description: "The Plan in full, with its new Routines",
    },
    400: errorResponse(
      "`invalid_request`: the id isn't a uuid or the Routines aren't valid; `unknown_exercises`: the Library has no Exercise for the slugs the message names. Nothing was changed"
    ),
    401: unauthorizedResponse,
    404: planNotFoundResponse,
    415: errorResponse("The body isn't `application/json`"),
    429: rateLimitedResponse,
    503: errorResponse(
      "`library_unavailable`: the Exercise slugs couldn't be checked or the Covers couldn't be read; nothing was changed, try again"
    ),
  },
  security: bearerSecurity,
  summary: "Replace a Plan's Routines",
});

/** The Plan a route addresses, by id. */
const PlanParams = z.object({ id: Id });

/** The id a kept row was read with; a row sent without one is new. */
const keptId = (row: string) =>
  Id.optional().openapi({
    description: `The ${row}'s id as \`GET /v1/plans/{id}\` shows it, to keep the ${row}; leave it out for a new one`,
  });

const SavedPlanSet = z
  .strictObject({ ...planSetFields, id: keptId("set") })
  .openapi("SavedPlanSet");

const SavedPlanExercise = z
  .strictObject({
    exercise_slug: ExerciseSlug,
    id: keptId("Routine Exercise"),
    sets: setsOf(SavedPlanSet),
  })
  .openapi("SavedPlanExercise");

/** A Routine as the whole-Plan save sends it. */
const savedPlanRoutineFields = {
  description: routineDescription.optional().openapi({
    description: "Left out, the Routine has none",
  }),
  exercises: exercisesOf(SavedPlanExercise),
  id: keptId("Routine"),
  name: routineName,
};

const SavedPlanRoutine = z
  .strictObject(savedPlanRoutineFields)
  .openapi("SavedPlanRoutine");

/** `SavedPlanRoutine` under its old name, the items of the old `workouts`. */
const SavedPlanWorkout = z
  .strictObject(savedPlanRoutineFields)
  .openapi("SavedPlanWorkout", { description: "A `SavedPlanRoutine`" });

const SavedPlanBody = routinesUnderOneName(
  z.strictObject({
    ...planMetadataFields,
    description: planMetadataFields.description.optional().openapi({
      description: "Left out, the Plan has none",
    }),
    note: planMetadataFields.note.openapi({
      description: "Left out (or `null`), the Plan has none",
    }),
    routines: routinesOf(SavedPlanRoutine, ROUTINES_SENT).optional(),
    workouts: routinesOf(SavedPlanWorkout, OLD_ROUTINES_SENT).optional(),
  })
).openapi("SavedPlan");

const savePlanRoute = createRoute({
  description:
    "Saves the whole Plan in one transaction: nothing changes unless all of it is saved. Send every detail and every Routine, Exercise and set the Plan should have, in order. The Routines go under `routines`, or under `workouts`, their old name: one of the two, never both. **A row sent with its `id` keeps it** and is updated in place, a row sent without one is created, and a row of the Plan the body leaves out is deleted; an optional field left out is cleared, the optional details `goal`, `place`, `experience_level` and `workout_duration` among them (`name` and `frequency` are always required). So past Workout Sessions stay linked to the Routines kept (a deleted Routine's Workout Sessions keep their logged sets but lose the link, and an open one keeps running), and a kept Routine keeps its `cover`: only new Routines get one, picked as creating a Plan does, among the Covers the kept ones don't hold. An `id` must be one of this Plan's rows, under the same parent it was read under: a row can't move to another Routine or Exercise. Every Exercise slug is checked against the Library first. Whether the Plan is active doesn't change. The last save wins: there's no version check, so a change made since the Plan was read is overwritten. A repeat is harmless.",
  method: "put",
  middleware: [requires("write")] as const,
  path: "/{id}",
  request: {
    body: {
      content: { "application/json": { schema: SavedPlanBody } },
      required: true,
    },
    params: PlanParams,
  },
  responses: {
    200: {
      content: { "application/json": { schema: PlanResponse } },
      description: "The saved Plan in full",
    },
    400: errorResponse(
      "`invalid_request`: the id isn't a uuid, the Plan isn't valid (its Routines sent under both `routines` and `workouts`, or under neither, among them), or an `id` isn't one of this Plan's rows under the parent it's sent under (or is sent twice); `unknown_exercises`: the Library has no Exercise for the slugs the message names. Nothing was changed"
    ),
    401: unauthorizedResponse,
    404: planNotFoundResponse,
    415: errorResponse("The body isn't `application/json`"),
    429: rateLimitedResponse,
    503: errorResponse(
      "`library_unavailable`: the Exercise slugs couldn't be checked or the Covers couldn't be read; nothing was changed, try again"
    ),
  },
  security: bearerSecurity,
  summary: "Save a whole Plan",
});

const PlanChangesBody = z
  // Strict, so `routines`, `workouts` (and any other field) are refused: this
  // route never touches Routines.
  .strictObject(planMetadataFields)
  .partial()
  // The refine answers the 400; minProperties says the same in the OpenAPI
  // document, which can't see a refine.
  .refine((changes) => Object.keys(changes).length > 0, {
    message: "Give at least one field to change",
  })
  .openapi("PlanChanges", { minProperties: 1 });

const updatePlanRoute = createRoute({
  description:
    "Changes only the given metadata fields. `null` clears the note, and the optional details `goal`, `place`, `experience_level` and `workout_duration` the same way; `name` and `frequency` can be changed but never cleared. The Plan's Routines, Exercises and sets, and their ids, are left as they are: a body with `routines` or `workouts` is refused. Doesn't change which Plan is active. A 404 changes nothing.",
  method: "patch",
  middleware: [requires("write")] as const,
  path: "/{id}",
  request: {
    body: {
      content: { "application/json": { schema: PlanChangesBody } },
      required: true,
    },
    params: PlanParams,
  },
  responses: {
    200: {
      content: { "application/json": { schema: PlanResponse } },
      description: "The changed Plan in full",
    },
    400: errorResponse(
      "`invalid_request`: the id isn't a uuid, or the changes aren't valid (no field, an unknown one such as `routines`, or a bad value); nothing was changed"
    ),
    401: unauthorizedResponse,
    404: planNotFoundResponse,
    415: errorResponse("The body isn't `application/json`"),
    429: rateLimitedResponse,
  },
  security: bearerSecurity,
  summary: "Change a Plan's details",
});

/** The body of a 404 for a Plan the User has no live copy of. */
const PLAN_NOT_FOUND = {
  error: { code: "not_found", message: "Plan not found" },
} as const;

const activatePlanRoute = createRoute({
  description:
    "Makes the Plan the User's active one; every other Plan of the User goes inactive, so at most one is active. Activating the active Plan changes nothing.",
  method: "post",
  middleware: [requires("write")] as const,
  path: "/{id}/activate",
  request: { params: PlanParams },
  responses: {
    200: {
      content: { "application/json": { schema: PlanResponse } },
      description: "The activated Plan in full",
    },
    400: errorResponse("`invalid_request`: the id isn't a uuid"),
    401: unauthorizedResponse,
    404: planNotFoundResponse,
    429: rateLimitedResponse,
  },
  security: bearerSecurity,
  summary: "Activate a Plan",
});

const deletePlanRoute = createRoute({
  description:
    "Soft-deletes the Plan: it leaves the User's Plans, stops being active, and answers 404 everywhere afterwards. The User's logged Workout Sessions stay. Deleting a Plan already deleted answers 204 again, so a retry is harmless.",
  method: "delete",
  middleware: [requires("write")] as const,
  path: "/{id}",
  request: { params: PlanParams },
  responses: {
    204: { description: "Deleted, now or before" },
    400: errorResponse("`invalid_request`: the id isn't a uuid"),
    401: unauthorizedResponse,
    404: errorResponse(
      "`not_found`: the User never had such a Plan (it's missing or another User's); nothing was changed"
    ),
    429: rateLimitedResponse,
  },
  security: bearerSecurity,
  summary: "Delete a Plan",
});

/** The sent Routines, each with the Cover picked for it (same order). */
const withCovers = (
  routines: z.infer<typeof NewPlanRoutine>[],
  covers: (string | null)[]
) => routines.map((routine, index) => ({ ...routine, cover: covers[index] }));

export const plans = new OpenAPIHono<ApiEnv>({
  defaultHook: invalidRequest,
})
  .openapi(listPlans, async (c) => {
    const found = await c.var.getServices().listPlans();

    // Parsed through the contract, so fields beyond it never go out.
    return c.json(
      PlanListResponse.parse({ data: found.map(listedPlanData) }),
      200
    );
  })
  .openapi(createPlanRoute, async (c) => {
    const body = c.req.valid("json");

    const {
      activate,
      routines: _routines,
      workouts: _workouts,
      ...plan
    } = body;

    const routines = sentRoutines(body);

    const check = await checkSlugsAndPickCovers({
      index: c.var.libraryIndex,
      library: c.var.exerciseLibrary,
      routines,
    });

    if (check.status !== "known") {
      const refusal = refusalOf(check);

      return c.json(refusal.body, refusal.status);
    }

    const created = await c.var
      .getServices()
      .createPlan(
        { ...plan, routines: withCovers(routines, check.covers) },
        { activate }
      );

    return c.json(PlanResponse.parse({ data: planData(created) }), 201);
  })
  // Before `/{id}`, which would otherwise answer "active" as a malformed id.
  .openapi(getActivePlan, async (c) => {
    const found = await c.var.getServices().getActivePlan();

    return c.json(
      ActivePlanResponse.parse({ data: found && planData(found) }),
      200
    );
  })
  .openapi(getPlan, async (c) => {
    const found = await c.var.getServices().getPlan(c.req.valid("param").id);

    if (!found) {
      return c.json(PLAN_NOT_FOUND, 404);
    }

    return c.json(PlanResponse.parse({ data: planData(found) }), 200);
  })
  .openapi(replaceRoutinesRoute, async (c) => {
    const { workouts: routines } = c.req.valid("json");

    // Every Routine is replaced, so none of the Plan's Covers stays in use.
    const check = await checkSlugsAndPickCovers({
      index: c.var.libraryIndex,
      library: c.var.exerciseLibrary,
      routines,
    });

    if (check.status !== "known") {
      const refusal = refusalOf(check);

      return c.json(refusal.body, refusal.status);
    }

    const replaced = await c.var
      .getServices()
      .replaceRoutines(
        c.req.valid("param").id,
        withCovers(routines, check.covers)
      );

    if (!replaced) {
      return c.json(PLAN_NOT_FOUND, 404);
    }

    return c.json(PlanResponse.parse({ data: planData(replaced) }), 200);
  })
  .openapi(savePlanRoute, async (c) => {
    const body = c.req.valid("json");

    const { routines: _routines, workouts: _workouts, ...plan } = body;
    const routines = sentRoutines(body);

    const check = await checkSlugsForCovers({
      index: c.var.libraryIndex,
      library: c.var.exerciseLibrary,
      routines,
    });

    if (check.status !== "known") {
      const refusal = refusalOf(check);

      return c.json(refusal.body, refusal.status);
    }

    const { value, weightUnit } = await c.var.getServices().savePlan(
      c.req.valid("param").id,
      { ...plan, routines },
      // In the save's transaction, given the Covers the kept Routines hold
      { coverNewRoutines: check.pickCovers }
    );

    switch (value.status) {
      case "not_found": {
        return c.json(PLAN_NOT_FOUND, 404);
      }

      case "invalid_ids": {
        return c.json(
          {
            error: {
              code: "invalid_request",
              message: `Not this Plan's, or not under the parent sent: ${value.ids.join(", ")}`,
            },
          },
          400
        );
      }

      case "saved": {
        return c.json(
          PlanResponse.parse({
            data: planData({ value: value.plan, weightUnit }),
          }),
          200
        );
      }
    }
  })
  .openapi(updatePlanRoute, async (c) => {
    const updated = await c.var
      .getServices()
      .updatePlan(c.req.valid("param").id, c.req.valid("json"));

    if (!updated) {
      return c.json(PLAN_NOT_FOUND, 404);
    }

    return c.json(PlanResponse.parse({ data: planData(updated) }), 200);
  })
  .openapi(activatePlanRoute, async (c) => {
    const activated = await c.var
      .getServices()
      .activatePlan(c.req.valid("param").id);

    if (!activated) {
      return c.json(PLAN_NOT_FOUND, 404);
    }

    return c.json(PlanResponse.parse({ data: planData(activated) }), 200);
  })
  .openapi(deletePlanRoute, async (c) => {
    const result = await c.var
      .getServices()
      .deletePlan(c.req.valid("param").id);

    // Already deleted answers 204 too; only a Plan the User never had is a 404
    if (!result) {
      return c.json(PLAN_NOT_FOUND, 404);
    }

    return c.body(null, 204);
  });
