import { isDeepStrictEqual } from "node:util";

import { isAppLanguage } from "@fitme/core";
import { createI18n } from "@fitme/i18n";
import { z } from "zod";

import {
  PLAN_PROPOSAL_ACCEPT,
  PLAN_PROPOSAL_DECLINE,
  PLAN_PROPOSAL_ROUTINE_FOLDED,
} from "../../../components/chat/cards/plan-proposal-ids";
import { parseNewPlanProposal } from "../../../lib/plan-proposal";
import type { NewPlanProposal } from "../../../lib/plan-proposal";
import { PROPOSE_PLAN, replayConversationSchema } from "../arnold-replay";
import { athleteContentSchema, startAthlete } from "../athlete";
import { SceneUnavailableError } from "../scene";
import type { CaptureScene, ExpectedElement } from "../scene";
import { snapshotExercises } from "../snapshot-exercises";

const SCENE_ID = "arnold-plan-proposal";

/** The shared Plan as the content saves it (`GET /v1/plans/{id}`). */
const savedPlanSchema = z.object({
  experience_level: z.string().nullable(),
  frequency: z.int(),
  goal: z.string().nullable(),
  name: z.string().trim().min(1),
  place: z.string().nullable(),
  routines: z
    .array(
      z.object({
        exercises: z.array(
          z.object({
            exercise_slug: z.string().min(1),
            sets: z.array(
              z.object({
                reps_recommended: z.number(),
                rest_recommended: z.number(),
                weight_recommended: z.number(),
              })
            ),
          })
        ),
        name: z.string().trim().min(1),
      })
    )
    .min(1),
  weight_unit: z.string(),
  workout_duration: z.int().nullable(),
});

type SavedPlan = z.infer<typeof savedPlanSchema>;

/** What the Scene reads of its content: the athlete, the Plan and the ask. */
const contentSchema = athleteContentSchema.extend({
  conversation: replayConversationSchema,
  plan: savedPlanSchema,
  units: z.object({ weight: z.string() }),
});

/** The details a Plan Proposal and the Plan it saves must share. */
const DETAILS = [
  "experience_level",
  "frequency",
  "goal",
  "name",
  "place",
  "workout_duration",
] as const;

/**
 * Where the proposal isn't the shared Plan: its details, a Routine by its
 * place (its name, Exercises and every set's reps, rest and weight, in the
 * Plan's own unit) or the number of Routines. Names only places, never what
 * they hold.
 */
const differencesOf = (proposal: NewPlanProposal, plan: SavedPlan) => {
  const problems = DETAILS.flatMap((detail) =>
    isDeepStrictEqual(proposal.details[detail] ?? null, plan[detail])
      ? []
      : [`its ${detail}`]
  );

  if (proposal.routines.length !== plan.routines.length) {
    problems.push("its Routines");
  }

  for (const [index, routine] of plan.routines.entries()) {
    const proposed = proposal.routines[index];

    const same =
      proposed !== undefined &&
      isDeepStrictEqual(
        {
          exercises: proposed.exercises.map(({ exerciseSlug, sets }) => ({
            exerciseSlug,
            sets: sets.map(({ reps, rest, weight }) => ({
              reps,
              rest,
              weight,
            })),
          })),
          name: proposed.name,
        },
        {
          exercises: routine.exercises.map(({ exercise_slug, sets }) => ({
            exerciseSlug: exercise_slug,
            sets: sets.map((set) => ({
              reps: set.reps_recommended,
              rest: set.rest_recommended,
              weight: set.weight_recommended,
            })),
          })),
          name: routine.name,
        }
      );

    if (!same && proposed !== undefined) {
      problems.push(`Routine ${index + 1}`);
    }
  }

  return problems;
};

/**
 * Arnold builds a Plan: the User's request, sent through the Arnold screen's
 * own send, Arnold's short introduction and the shared four-day Plan as a
 * new Plan's Plan Proposal (ADR 0027), still waiting for the User's answer:
 * Decline and Save Plan under it, never the saved card. The Conversation is
 * the Scene content's, in the capture's App language, replayed as eve's
 * events with no model, its `propose_plan` call held for approval, which the
 * replay never answers, so nothing is ever saved. The card opens its first
 * Routine; the Scene's flow (`flows/scenes/arnold-plan-proposal.yaml`) folds
 * it through its head, so the request, the Plan's name, every Routine's head
 * and both answers show together, each Routine's head folded.
 *
 * The proposal must be exactly the shared Plan (its details, Routine order,
 * Exercises and set targets, in the region's unit, which the athlete's
 * Profile sets), so the card and the Plan detail Scene show the same Plan;
 * and the first Routine's Exercises, which show before it's folded, must be
 * in the pinned Library snapshot with a name in the App language.
 */
export const scene: CaptureScene = {
  id: SCENE_ID,
  prepare: ({
    backend,
    capture,
    content,
    library,
    origin,
    serveConversation,
    serveLibrary,
  }) => {
    if (capture === null) {
      throw new SceneUnavailableError(
        `the Scene "${SCENE_ID}" needs a capture`
      );
    }

    const { appLanguage } = capture;

    if (!isAppLanguage(appLanguage)) {
      throw new SceneUnavailableError(`no App language "${appLanguage}"`);
    }

    const parsed = contentSchema.safeParse(content());

    if (!parsed.success) {
      throw new SceneUnavailableError(
        `the Scene "${SCENE_ID}" has no complete Conversation and Plan in ${appLanguage}`
      );
    }

    const { conversation, plan, units } = parsed.data;
    const [call, ...more] = conversation.toolCalls;

    if (
      call?.toolName !== PROPOSE_PLAN ||
      call.output !== undefined ||
      more.length > 0
    ) {
      throw new SceneUnavailableError(
        `the Scene "${SCENE_ID}" needs one Plan Proposal waiting for an answer`
      );
    }

    const proposal = parseNewPlanProposal(call.input);

    if (proposal === null) {
      throw new SceneUnavailableError(
        `the Scene "${SCENE_ID}" needs a new Plan's Plan Proposal`
      );
    }

    const differences = differencesOf(proposal, plan);

    if (plan.weight_unit !== units.weight) {
      differences.push("its unit");
    }

    if (differences.length > 0) {
      throw new SceneUnavailableError(
        `the Scene "${SCENE_ID}"'s Plan Proposal isn't the shared Plan in ${appLanguage}: ${differences.join(", ")}`
      );
    }

    // The first Routine opens with its Exercises before the flow folds it.
    const snapshot = library();
    const exerciseElement = snapshotExercises(snapshot, appLanguage);

    for (const { exercise_slug } of plan.routines[0]?.exercises ?? []) {
      exerciseElement(exercise_slug);
    }

    const i18n = createI18n(appLanguage);

    // Each Routine's head, read as its name, Exercise count and duration,
    // and folded: the flow folded the one that opened.
    const routines = plan.routines.map(({ name }, index): ExpectedElement => ({
      id: `routine-${index + 1}`,
      label: name.trim(),
      media: null,
      testId: PLAN_PROPOSAL_ROUTINE_FOLDED,
    }));

    const athlete = startAthlete(parsed.data, {
      backend,
      origin,
      // The Arnold screen sends it as the User's message, as the planner's
      // hands-over do: the real send, with no keyboard on screen.
      route: `/arnold?initialMessage=${encodeURIComponent(conversation.userMessage)}`,
    });

    serveLibrary(snapshot);
    serveConversation(conversation);

    return {
      ...athlete,
      expect: {
        list: null,
        video: null,
        visible: [
          {
            id: "request",
            label: conversation.userMessage.trim(),
            media: null,
          },
          {
            id: "introduction",
            label: conversation.reply.trim(),
            media: null,
          },
          { id: "plan", label: plan.name.trim(), media: null },
          ...routines,
          // Both answers, so a proposal still waiting: never the saved card.
          {
            id: "decline",
            label: i18n.t("arnold.proposal.decline"),
            media: null,
            testId: PLAN_PROPOSAL_DECLINE,
          },
          {
            id: "save-plan",
            label: i18n.t("arnold.proposal.saveNewPlan"),
            media: null,
            testId: PLAN_PROPOSAL_ACCEPT,
          },
        ],
      },
    };
  },
};

/** The Scene's content, for a test that builds a sample of its own. */
export type ArnoldPlanProposalContent = z.input<typeof contentSchema>;
