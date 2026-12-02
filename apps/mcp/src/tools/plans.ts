import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import type { ToolContext } from "../context.js";
import {
  asJson,
  pickDefined,
  READ_ONLY,
  requireFound,
  ToolError,
  WEIGHT_UNIT_NOTE,
  withServices,
} from "./helpers.js";
import {
  EXERCISE_NOTE_NOTE,
  namedPlan,
  requireKnownSlugs,
  withCovers,
  routineSlugs,
} from "./library.js";
import * as planSchemas from "./plan-schemas.js";
import { planNoteSchema, routinesSchema } from "./plan-schemas.js";
import { routinesOnly } from "./routines.js";

const planMetadata = planSchemas.planMetadataShape;

const planIdSchema = z.guid().describe("Plan id (plans.id).");

/** What a Routine's `cover` is, for every tool showing Routines. */
const COVER_NOTE =
  "Each routine's `cover` is the id of its Library Cover photo, or null while it has none; it's set by Fitme, never by tool input.";

/**
 * A plan's training days are its `routines` (ADR 0029); a workout is what the
 * user does, a workout session.
 */
const ROUTINE_NOTE =
  "A plan's training days are its `routines`; a workout session is the training the user does from one.";

const planNotFound = (planId: string) =>
  `Plan ${planId} not found (it may have been deleted or belong to another user).`;

const registerPlanReadTools = (server: McpServer, ctx: ToolContext) => {
  server.registerTool(
    "list_plans",
    {
      annotations: READ_ONLY,
      description: `Lists the authenticated user's training plans, newest first, with a summary of each plan's routines (id, name, order, exercise count, cover). Routines are in rotation order: the first one is up next. \`is_active\` marks the plan the app is following. Use get_plan for exercises and sets. ${ROUTINE_NOTE} ${COVER_NOTE}`,
      inputSchema: {},
      title: "List plans",
    },
    withServices(ctx, async (_args, services) => {
      const plans = await services.listPlans();

      return asJson(plans.map(routinesOnly));
    })
  );

  server.registerTool(
    "get_plan",
    {
      annotations: READ_ONLY,
      description: `Returns one of the user's plans in full: routines in rotation order (first = next up), each with its exercises (routine_exercises.id, the Exercise's \`exercise_slug\`, \`name\` and \`muscle_groups\` from the Library) and recommended sets. Routine ids are what start_workout_session needs. ${ROUTINE_NOTE} ${EXERCISE_NOTE_NOTE} ${COVER_NOTE} ${WEIGHT_UNIT_NOTE}`,
      inputSchema: { planId: planIdSchema },
      title: "Get plan",
    },
    withServices(ctx, async ({ planId }, services) => {
      const { exerciseNotes, value } = await services.getPlan(planId);

      return asJson(
        await namedPlan(
          ctx,
          requireFound(value, planNotFound(planId)),
          exerciseNotes
        )
      );
    })
  );
};

const registerPlanWriteTools = (server: McpServer, ctx: ToolContext) => {
  server.registerTool(
    "create_plan",
    {
      annotations: {
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
        readOnlyHint: false,
      },
      description: `Creates a training plan for the user and makes it their ACTIVE plan (every other plan is deactivated). Look up Exercise slugs with list_exercises first; unknown slugs are rejected and nothing is saved. Order of routines, exercises and sets comes from their array position. Use list_plan_options for valid goal / place / experience_level values. ${WEIGHT_UNIT_NOTE} Returns the created plan in full, as get_plan shows it.`,
      // strict: an old `workouts` is refused, never stripped (ADR 0029)
      inputSchema: z.strictObject({
        ...planMetadata,
        note: planNoteSchema.optional(),
        routines: routinesSchema,
      }),
      title: "Create plan",
    },
    withServices(ctx, async (plan, services) => {
      const checked = await requireKnownSlugs(ctx, routineSlugs(plan.routines));

      const routines = withCovers(plan.routines, checked);

      const { exerciseNotes, value } = await services.createPlan({
        ...plan,
        routines,
      });

      // Named after the transaction, like any read: never fails the write
      return asJson(await namedPlan(ctx, value, exerciseNotes));
    })
  );

  server.registerTool(
    "update_plan",
    {
      annotations: {
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
        readOnlyHint: false,
      },
      description: `Updates one of the user's plans. Pass only the fields to change. Without \`routines\`, only the given metadata fields are updated and routine ids stay the same. With \`routines\`, ALL existing routines are deleted and recreated from the array (send the complete list, not a diff; unknown Exercise slugs are rejected and nothing is saved): routine / exercise / set ids change, and past workout sessions keep their logged sets but lose the link to their routine. Does not change which plan is active. ${WEIGHT_UNIT_NOTE} Returns the updated plan in full, as get_plan shows it.`,
      // strict: an old `workouts` is refused, never stripped into an update
      // that changes nothing (ADR 0029)
      inputSchema: z.strictObject({
        description: planMetadata.description.optional(),
        experience_level: planMetadata.experience_level.optional(),
        frequency: planMetadata.frequency.optional(),
        goal: planMetadata.goal.optional(),
        name: planMetadata.name.optional(),
        note: planNoteSchema
          .nullable()
          .optional()
          .describe("Free-form note; null clears it."),
        place: planMetadata.place.optional(),
        planId: planIdSchema,
        routines: routinesSchema.optional(),
        workout_duration: planMetadata.workout_duration.optional(),
      }),
      title: "Update plan",
    },
    withServices(ctx, async ({ planId, routines, ...fields }, services) => {
      const metadata = pickDefined(fields);

      if (!routines && Object.keys(metadata).length === 0) {
        throw new ToolError(
          "Nothing to update: pass at least one plan field or `routines`."
        );
      }

      const checked = routines
        ? await requireKnownSlugs(ctx, routineSlugs(routines))
        : undefined;

      // without routines, the Routines and their Covers stay as they are
      const changes =
        routines && checked
          ? { ...metadata, routines: withCovers(routines, checked) }
          : metadata;

      const { exerciseNotes, value } = await services.updatePlan(
        planId,
        changes
      );

      const updated = requireFound(value, planNotFound(planId));

      // Named after the transaction, like any read: never fails the write
      return asJson(await namedPlan(ctx, updated, exerciseNotes));
    })
  );

  server.registerTool(
    "delete_plan",
    {
      annotations: {
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: false,
      },
      description:
        "Deletes one of the user's plans (soft delete, like the app: it disappears from list_plans/get_plan and is deactivated; logged workout sessions are kept). Deleting an already deleted plan is a no-op (`alreadyDeleted: true`).",
      inputSchema: { planId: planIdSchema },
      title: "Delete plan",
    },
    withServices(ctx, async ({ planId }, services) =>
      asJson(
        requireFound(await services.deletePlan(planId), planNotFound(planId))
      )
    )
  );

  server.registerTool(
    "activate_plan",
    {
      annotations: {
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: false,
      },
      description:
        "Makes one of the user's plans the active plan (the one the app follows); every other plan is deactivated. Returns the plan summary (same shape as list_plans).",
      inputSchema: { planId: planIdSchema },
      title: "Activate plan",
    },
    withServices(ctx, async ({ planId }, services) =>
      asJson({
        activated: true,
        plan: routinesOnly(
          requireFound(
            await services.activatePlan(planId),
            planNotFound(planId)
          )
        ),
      })
    )
  );
};

export const registerPlanTools = (server: McpServer, ctx: ToolContext) => {
  registerPlanReadTools(server, ctx);
  registerPlanWriteTools(server, ctx);
};
