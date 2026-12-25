import { experienceLevels, goals, isAppLanguage, places } from "@fitme/core";
import { createI18n, formatCount } from "@fitme/i18n";
import { z } from "zod";

import { athleteContentSchema, startAthlete } from "../athlete";
import { SceneUnavailableError } from "../scene";
import type { CaptureScene, ExpectedElement } from "../scene";
import { snapshotExercises } from "../snapshot-exercises";
import { seedTraining } from "../training";

/**
 * The Plan's shape: four Routines of five different Exercises each, every
 * Exercise's thumbnail on its Routine's row (the row shows five whole; a
 * sixth would turn the fifth into "+N").
 */
export const PLAN_ROUTINES = 4;
export const ROUTINE_EXERCISES = 5;

/** The open Workout bar (`components/plans/open-workout-bar.tsx`). */
const OPEN_WORKOUT_BAR = "open-workout-bar";

const setSchema = z.object({
  id: z.string().min(1),
  order: z.int(),
  reps_recommended: z.number(),
  rest_recommended: z.number(),
  weight_recommended: z.number(),
});

/**
 * The saved Plan as `GET /v1/plans/{id}` answers it (the Scene content's),
 * with every detail the hero shows set and the Plan active.
 */
const planSchema = z.object({
  description: z.string().nullable(),
  experience_level: z.enum(experienceLevels),
  frequency: z.int().positive(),
  goal: z.enum(goals),
  id: z.string().min(1),
  is_active: z.literal(true),
  name: z.string().min(1),
  place: z.enum(places),
  routines: z.array(
    z.object({
      exercises: z.array(
        z.object({
          exercise_slug: z.string().min(1),
          id: z.string().min(1),
          order: z.int(),
          sets: z.array(setSchema).min(1),
        })
      ),
      id: z.string().min(1),
      name: z.string().min(1),
      order: z.int(),
    })
  ),
  workout_duration: z.int().positive(),
});

/** What the Scene reads of its content: the athlete, the day and the Plan. */
const contentSchema = athleteContentSchema.extend({ plan: planSchema });

type ScenePlan = z.infer<typeof planSchema>;

/** Rows, Exercises and sets by their place: the order the screen shows. */
const byOrder = (a: { order: number }, b: { order: number }) =>
  a.order - b.order;

/** A detail of the Plan's hero the capture must show: text, no image. */
const detail = (id: string, label: string): ExpectedElement => ({
  id,
  label,
  media: [],
});

/**
 * The Plan's Routine rows in rotation order, each read as its name and its
 * Exercise count (one Exercise short reads another count, and fails as
 * missing content) with its Exercises' thumbnails as the Library snapshot
 * serves them. Refuses a Plan that isn't four Routines of five different
 * Exercises, and an Exercise the snapshot hasn't got in the App language,
 * naming ids and slugs alone.
 */
const routineRows = (
  plan: ScenePlan,
  thumbnailsOf: (slug: string) => readonly string[],
  exerciseCount: string
): ExpectedElement[] => {
  if (plan.routines.length !== PLAN_ROUTINES) {
    throw new SceneUnavailableError(
      `the Plan has ${plan.routines.length} Routines, not ${PLAN_ROUTINES}`
    );
  }

  return plan.routines.toSorted(byOrder).map((routine) => {
    const slugs = routine.exercises
      .toSorted(byOrder)
      .map(({ exercise_slug }) => exercise_slug);

    if (
      slugs.length !== ROUTINE_EXERCISES ||
      new Set(slugs).size !== ROUTINE_EXERCISES
    ) {
      throw new SceneUnavailableError(
        `the Routine ${routine.id} hasn't ${ROUTINE_EXERCISES} different Exercises`
      );
    }

    return {
      id: routine.id,
      label: `${routine.name}, ${exerciseCount}`,
      media: slugs.flatMap(thumbnailsOf),
    };
  });
};

/**
 * The Plan detail Scene: the athlete's active Plan on its own screen, pushed
 * over the Workout tab as the app opens it, with no Workout Session open.
 * Its hero names the Plan and its details in the App language, and its four Routines follow in rotation order, each row with
 * its five Exercises' thumbnails from the pinned snapshot of the real
 * Library. The Plan is the Scene content's, the one Arnold's Plan Proposal
 * is built from, ids and all.
 */
export const scene: CaptureScene = {
  id: "plan-detail",
  prepare: ({ backend, capture, content, library, origin, serveLibrary }) => {
    if (capture === null) {
      throw new SceneUnavailableError(
        'the Scene "plan-detail" needs a capture'
      );
    }

    const { appLanguage } = capture;

    if (!isAppLanguage(appLanguage)) {
      throw new SceneUnavailableError(`no App language "${appLanguage}"`);
    }

    const snapshot = library();
    const exerciseElement = snapshotExercises(snapshot, appLanguage);

    const sceneContent = contentSchema.parse(content());
    const { plan } = sceneContent;
    const i18n = createI18n(appLanguage);

    const rows = routineRows(
      plan,
      (slug) => exerciseElement(slug).element.media,
      formatCount(i18n, "exercises", ROUTINE_EXERCISES)
    );

    const athlete = startAthlete(sceneContent, {
      backend,
      origin,
      route: `/plans/${plan.id}`,
    });

    // The Plan with every id as the content has it, the same Plan in every
    // Scene, and no Workout Session at all, so none is open.
    seedTraining(backend, { plan, workoutSessions: [] });
    serveLibrary(snapshot);

    return {
      expect: {
        absent: [
          { id: "open-workout-bar", media: [], testId: OPEN_WORKOUT_BAR },
        ],
        list: { items: rows, required: PLAN_ROUTINES },
        visible: [
          detail("active", i18n.t("plans.active")),
          detail("plan-name", plan.name),
          detail("goal", i18n.t(`choices.goal.${plan.goal}`)),
          detail(
            "level",
            i18n.t(`choices.experienceLevel.${plan.experience_level}`)
          ),
          detail(
            "frequency",
            i18n.t("plans.frequency", { count: plan.frequency })
          ),
          detail(
            "duration",
            i18n.t("plannedRoutine.durationMinutes", {
              minutes: plan.workout_duration,
            })
          ),
          detail("place", i18n.t(`choices.place.${plan.place}`)),
          detail("routines", i18n.t("home.routines")),
        ],
        video: null,
      },
      ...athlete,
    };
  },
};
