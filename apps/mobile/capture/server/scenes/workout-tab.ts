import { isAppLanguage, thisWeek } from "@fitme/core";
import { createI18n, formatCount, formatDate } from "@fitme/i18n";
import type { Translator } from "@fitme/i18n";
import { z } from "zod";

import {
  plannedMuscleGroupsOf,
  trainedMuscleGroupsOf,
} from "../../../lib/muscles-trained";
import type { TrainedMuscleGroup } from "../../../lib/muscles-trained";
import { athleteContentSchema, startAthlete } from "../athlete";
import { SceneUnavailableError } from "../scene";
import type { CaptureScene } from "../scene";
import { snapshotExercises } from "../snapshot-exercises";
import { seedTraining, trainingContentSchema } from "../training";

const SCENE_ID = "workout-tab";

/**
 * The Exercises whose thumbnails a Routine's card draws: three, and the
 * fourth faded behind "+N" (`components/routines/routine-carousel-card.tsx`).
 */
export const CARD_THUMBNAILS = 4;

/** How many Muscle groups the Muscles Trained card names before "+N". */
const NAMED_GROUPS = 3;

/** What the Scene reads of its content: its own day, the week and the streak. */
const contentSchema = athleteContentSchema
  .extend(trainingContentSchema.shape)
  .extend({ weeklyStreak: z.int().positive() });

type WorkoutTabContent = z.output<typeof contentSchema>;

type ContentSession = WorkoutTabContent["workoutSessions"][number];

const refuse = (why: string): never => {
  throw new SceneUnavailableError(`the Scene "${SCENE_ID}" ${why}`);
};

/** A session as This Week counts it, from the sets its Exercises hold. */
const progressOf = ({ exercises, finished_at, started_at }: ContentSession) => {
  const trained = exercises.map(({ exercise_slug, sets }) => ({
    exercise_slug,
    logged: sets.filter(({ reps_completed }) => (reps_completed ?? 0) > 0),
  }));

  const logged = trained.flatMap((exercise) => exercise.logged);

  return {
    completed_rep_count: logged.reduce(
      (sum, { reps_completed }) => sum + (reps_completed ?? 0),
      0
    ),
    finished_at,
    started_at,
    trained_exercises: trained.map((exercise) => ({
      exercise_slug: exercise.exercise_slug,
      set_count: exercise.logged.length,
    })),
    volume: logged.reduce(
      (sum, { reps_completed, weight_completed }) =>
        sum + (reps_completed ?? 0) * (weight_completed ?? 0),
      0
    ),
  };
};

/**
 * The week strip as VoiceOver reads it (`components/home/week-strip.tsx`):
 * the month, the days trained and the Weekly streak, a sentence each.
 */
const weekStripLabel = (
  i18n: Translator,
  {
    now,
    streak,
    trainedDays,
  }: {
    readonly now: Date;
    readonly streak: number;
    readonly trainedDays: readonly Date[];
  }
) => {
  const days = trainedDays.map((day) => formatDate(i18n, day, "longWeekday"));

  return (
    [
      formatDate(i18n, now, "monthYear"),
      i18n.t("home.week.trainedOn", { days: days.join(", ") }),
      i18n.t("history.streak.spoken", { count: streak }),
    ]
      // `грудень 2026 р.` ends its own sentence already.
      .map((part, index) =>
        index < 2 && !part.endsWith(".") ? `${part}.` : part
      )
      .join(" ")
  );
};

/** The Muscles Trained card's copy, as VoiceOver reads it. */
const musclesLabel = (i18n: Translator, names: readonly string[]) => {
  const named = names.slice(0, NAMED_GROUPS).join(", ");
  const more = names.length - NAMED_GROUPS;

  return [
    i18n.t("home.thisWeek.muscles.title"),
    i18n.t("home.thisWeek.muscles.count", { count: names.length }),
    more > 0
      ? `${named} ${i18n.t("home.thisWeek.muscles.moreSpoken", { count: more })}`
      : named,
  ].join(", ");
};

/**
 * The Workout tab, where the app opens: a trained week at its top, later the
 * same week than the other Scenes (the content's own `capturedAt`), with the
 * athlete's active Plan and no Workout Session open. It shows the month with
 * the Weekly streak and the days trained, the Next Routine's card with Start,
 * and This Week's Muscles Trained; Volume and Time run on under the tab bar.
 * Every value on this tab falls back quietly when its read is missing (no
 * day filled, "—", the empty state), so the expectation names what each one
 * reads: a week that didn't load fails as missing content.
 */
export const scene: CaptureScene = {
  id: SCENE_ID,
  prepare: ({ backend, capture, content, library, origin, serveLibrary }) => {
    if (capture === null) {
      return refuse("needs a capture");
    }

    const { appLanguage } = capture;

    if (!isAppLanguage(appLanguage)) {
      return refuse(`has no App language "${appLanguage}"`);
    }

    const parsed = contentSchema.safeParse(content());

    if (!parsed.success) {
      return refuse(`has no complete content in ${appLanguage}`);
    }

    const { data } = parsed;
    const { plan, weeklyStreak, workoutSessions } = data;
    const now = new Date(data.capturedAt);

    if (workoutSessions.some(({ finished_at }) => finished_at === null)) {
      return refuse("shows Start, so it can't have an open session");
    }

    const week = thisWeek(workoutSessions.map(progressOf), now);
    const [next] = plan.routines.toSorted((a, b) => a.order - b.order);

    if (next === undefined || week.totals.count === 0) {
      return refuse("needs a Routine and a session this week");
    }

    const snapshot = library();
    const exerciseElement = snapshotExercises(snapshot, appLanguage);

    // Every Routine's card looks its Exercises up, not the one in view alone.
    const bySlug = Object.fromEntries(
      plan.routines.flatMap((routine) =>
        routine.exercises.map(({ exercise_slug: slug }) => {
          const { element, muscleGroups } = exerciseElement(slug);

          return [slug, { media: element.media, muscle_groups: muscleGroups }];
        })
      )
    );

    const i18n = createI18n(appLanguage);

    const namesOf = (groups: readonly TrainedMuscleGroup[]) =>
      groups.map(({ group }) => i18n.t(`choices.muscleGroup.${group}`));

    const exercises = next.exercises.toSorted((a, b) => a.order - b.order);

    const cardLabel = [
      next.name,
      formatCount(i18n, "exercises", exercises.length),
      ...(plan.workout_duration === null
        ? []
        : [formatCount(i18n, "minutes", plan.workout_duration)]),
      i18n.t("home.card.muscleGroups", {
        muscleGroups: namesOf(plannedMuscleGroupsOf(exercises, bySlug)).join(
          ", "
        ),
      }),
    ].join(", ");

    const athlete = startAthlete(data, { backend, origin, route: "/" });

    seedTraining(backend, data);
    backend.weeklyStreak = weeklyStreak;
    serveLibrary(snapshot);

    return {
      ...athlete,
      expect: {
        list: null,
        video: null,
        visible: [
          {
            id: "week",
            label: weekStripLabel(i18n, {
              now,
              streak: weeklyStreak,
              trainedDays: week.days.flatMap(({ date, trained }) =>
                trained ? [date] : []
              ),
            }),
            media: [],
          },
          { id: "routines", label: i18n.t("home.routines"), media: [] },
          {
            id: "next-routine",
            label: cardLabel,
            media: exercises
              .slice(0, CARD_THUMBNAILS)
              .flatMap(({ exercise_slug: slug }) => bySlug[slug]?.media ?? []),
          },
          {
            id: "start",
            label: i18n.t("home.card.startNamed", { name: next.name }),
            media: [],
          },
          {
            id: "routine-position",
            label: i18n.t("home.carousel.position", {
              current: 1,
              total: plan.routines.length,
            }),
            media: [],
          },
          {
            id: "this-week",
            label: i18n.t("home.thisWeek.title"),
            media: [],
          },
          {
            id: "muscles-trained",
            label: musclesLabel(
              i18n,
              namesOf(trainedMuscleGroupsOf(week.trainedExercises, bySlug))
            ),
            media: [],
          },
        ],
      },
    };
  },
};
