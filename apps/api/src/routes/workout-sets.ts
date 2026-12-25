import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";

import { bearerSecurity, requires } from "../auth.js";
import type { ApiEnv } from "../auth.js";
import {
  errorResponse,
  Id,
  invalidRequest,
  invalidRequestResponse,
  NOTE_REFUSALS,
  NoteText,
  rateLimitedResponse,
  unauthorizedResponse,
} from "../schemas.js";
import type { WorkoutFamily } from "../workout-families.js";

/**
 * The routes of a family's Workout Exercises' sets (ADR 0036):
 * `/v1/workout-sets`, and `/v1/workout-session-sets` until it's removed. Both
 * run the same handlers over the same services and differ only in the
 * family's names.
 */
export const workoutSetRoutes = (family: WorkoutFamily) => {
  const {
    describing,
    finished,
    finishedError,
    finishedResponse,
    LoggedSet,
    noun,
    WorkoutSetResponse,
  } = family;

  const described = describing("sets");

  const setNotFound = {
    error: { code: "not_found", message: `${noun} set not found` },
  } as const;

  const logSetRoute = createRoute({
    ...described(
      "PATCH /{id}",
      `Records the reps and weight done for one set of an open ${noun}, and when (\`logged_at\`, now). Logging the same set again overwrites the earlier result. A finished ${noun}'s sets can't change.`,
      { differs: "finished" }
    ),
    method: "patch",
    middleware: [requires("write")] as const,
    path: "/{id}",
    request: {
      body: {
        content: { "application/json": { schema: LoggedSet } },
        required: true,
      },
      params: z.object({ id: Id }),
    },
    responses: {
      200: {
        content: { "application/json": { schema: WorkoutSetResponse } },
        description: "The logged set",
      },
      400: invalidRequestResponse,
      401: unauthorizedResponse,
      404: errorResponse(
        `\`not_found\`: no set of the User's ${noun}s has this id`
      ),
      409: errorResponse(
        `\`${finished}\`: the set's ${noun} is finished; nothing was written`
      ),
      415: errorResponse("The body isn't `application/json`"),
      429: rateLimitedResponse,
    },
    security: bearerSecurity,
    summary: `Log a ${noun} set`,
  });

  const removeSetRoute = createRoute({
    ...described(
      "DELETE /{id}",
      `Removes a set, logged or not, from an open ${noun}. The remaining sets keep their \`order\`, and the Plan is untouched: the Plan Update never removes a set from an Exercise that stays. An Exercise whose last set is removed stays, with no sets. Idempotent: an id the User has no ${noun} set with (already removed, never existed, or another User's, which is left untouched) answers 204 too. A finished ${noun} can't change.`,
      { differs: "finished" }
    ),
    method: "delete",
    middleware: [requires("write")] as const,
    path: "/{id}",
    request: { params: z.object({ id: Id }) },
    responses: {
      204: {
        description: `The User has no ${noun} set with this id now`,
      },
      400: invalidRequestResponse,
      401: unauthorizedResponse,
      409: finishedResponse,
      429: rateLimitedResponse,
    },
    security: bearerSecurity,
    summary: `Remove a set from a ${noun}`,
  });

  const setNoteRoute = createRoute({
    ...described(
      "PUT /{id}/note",
      `Sets the User's note on one logged set (one with \`reps_completed\`, a bodyweight set included) to \`note\`, trimmed; empty or whitespace-only text clears it. Unlike the other set writes it works on a finished ${noun} too, and it changes nothing but the note: not the result, \`logged_at\` or \`order\`. The last save wins, and a repeat answers the same.`
    ),
    method: "put",
    middleware: [requires("write")] as const,
    path: "/{id}/note",
    request: {
      body: {
        content: {
          "application/json": { schema: z.strictObject({ note: NoteText }) },
        },
        required: true,
      },
      params: z.object({ id: Id }),
    },
    responses: {
      200: {
        content: { "application/json": { schema: WorkoutSetResponse } },
        description: "The set with its note as saved (`null` once cleared)",
      },
      400: invalidRequestResponse,
      401: unauthorizedResponse,
      404: errorResponse(
        `\`not_found\`: no set of the User's ${noun}s has this id; nothing was written`
      ),
      409: errorResponse(
        "`set_not_logged`: the set has no reps logged, so it can't carry a note; nothing was written"
      ),
      415: errorResponse("The body isn't `application/json`"),
      429: rateLimitedResponse,
    },
    security: bearerSecurity,
    summary: `Set a ${noun} set's note`,
  });

  return new OpenAPIHono<ApiEnv>({
    defaultHook: invalidRequest,
  })
    .openapi(logSetRoute, async (c) => {
      const { id } = c.req.valid("param");
      const { reps_completed, weight_completed } = c.req.valid("json");

      const { value, weightUnit } = await c.var.getServices().logSet({
        repsCompleted: reps_completed,
        setId: id,
        weightCompleted: weight_completed,
      });

      if (value.status === "not_found") {
        return c.json(setNotFound, 404);
      }

      if (value.status === "workout_finished") {
        return c.json(
          {
            error: {
              code: finished,
              message: `${noun} ${value.workoutId} was finished at ${value.finishedAt}; its sets can no longer be logged`,
            },
          },
          409
        );
      }

      return c.json(
        WorkoutSetResponse.parse({
          data: { ...value.set, weight_unit: weightUnit },
        }),
        200
      );
    })
    .openapi(removeSetRoute, async (c) => {
      const result = await c.var
        .getServices()
        .removeSetFromWorkout(c.req.valid("param").id);

      if (result.status === "workout_finished") {
        return c.json(finishedError(result.workoutId, result.finishedAt), 409);
      }

      // Nothing removed reads the same whether it was already removed, never
      // existed or is another User's: each answers 204, so a retried remove
      // succeeds and no id is revealed.
      return c.body(null, 204);
    })
    .openapi(setNoteRoute, async (c) => {
      const { id } = c.req.valid("param");
      const { note } = c.req.valid("json");

      const { value, weightUnit } = await c.var
        .getServices()
        .setWorkoutSetNote({ note, setId: id });

      if (value.status === "not_found") {
        return c.json(setNotFound, 404);
      }

      if (value.status === "not_logged") {
        return c.json(
          {
            error: {
              code: "set_not_logged",
              message: `${noun} set ${id} has no reps logged; only a logged set can carry a note`,
            },
          },
          409
        );
      }

      // The schema ran the same rule, so this only guards against the two
      // drifting apart; the message still never quotes the text.
      if (value.status === "invalid") {
        return c.json(
          {
            error: {
              code: "invalid_request",
              message: `note: ${NOTE_REFUSALS[value.reason]}`,
            },
          },
          400
        );
      }

      // No expected note is sent, so a conflict means the service and this
      // route disagree: a reported 500 rather than another writer's text
      // answered as this save.
      if (value.status === "conflict") {
        throw new Error(
          "Setting a set's note with no expected note conflicted"
        );
      }

      return c.json(
        WorkoutSetResponse.parse({
          data: { ...value.set, weight_unit: weightUnit },
        }),
        200
      );
    });
};
