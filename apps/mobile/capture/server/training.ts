/**
 * The athlete's training as the Scene content has it
 * (`scripts/marketing-content.mjs`' snapshot): the saved Plan as
 * `GET /v1/plans/{id}` answers it and the Workout Sessions as
 * `GET /v1/workout-sessions/{id}` does, seeded into the fake Public API's
 * rows as they are, ids and weights included, so the app reads them back
 * through the real routes. Previous sets aren't seeded: the fake works them
 * out from the rows by the API's rule, as the real one does.
 */
import { experienceLevels, goals, places } from "@fitme/core";
import { z } from "zod";

import type { SceneContext } from "./scene";

const planSetSchema = z.object({
  id: z.string().min(1),
  order: z.int().positive(),
  reps_recommended: z.number(),
  rest_recommended: z.number(),
  weight_recommended: z.number(),
});

const planSchema = z.object({
  description: z.string().nullable(),
  experience_level: z.enum(experienceLevels).nullable(),
  frequency: z.int().positive(),
  goal: z.enum(goals).nullable(),
  id: z.string().min(1),
  is_active: z.boolean(),
  name: z.string().min(1),
  place: z.enum(places).nullable(),
  routines: z.array(
    z.object({
      exercises: z.array(
        z.object({
          exercise_slug: z.string().min(1),
          id: z.string().min(1),
          order: z.int().positive(),
          sets: z.array(planSetSchema),
        })
      ),
      id: z.string().min(1),
      name: z.string().min(1),
      order: z.int().positive(),
    })
  ),
  workout_duration: z.int().positive().nullable(),
});

const sessionSetSchema = z.object({
  id: z.string().min(1),
  logged_at: z.string().nullable(),
  note: z.string().nullable(),
  order: z.int().positive(),
  reps_completed: z.number().nullable(),
  reps_recommended: z.number().nullable(),
  rest_recommended: z.number().nullable(),
  weight_completed: z.number().nullable(),
  weight_recommended: z.number().nullable(),
});

const workoutSessionSchema = z.object({
  exercises: z.array(
    z.object({
      exercise_slug: z.string().min(1),
      id: z.string().min(1),
      order: z.int().positive(),
      /** What the API answers, worked out from the rows: never seeded. */
      previous_sets: z.array(
        z.object({
          number: z.int().positive(),
          reps_completed: z.number(),
          weight_completed: z.number().nullable(),
        })
      ),
      sets: z.array(sessionSetSchema),
    })
  ),
  finished_at: z.string().nullable(),
  id: z.string().min(1),
  plan: z.object({ id: z.string().min(1) }).nullable(),
  routine: z.object({ id: z.string().min(1), name: z.string() }).nullable(),
  started_at: z.string(),
  weight_unit: z.enum(["kg", "lbs"]),
});

/** What a Scene reads of its content for the athlete's training. */
export const trainingContentSchema = z.object({
  plan: planSchema,
  workoutSessions: z.array(workoutSessionSchema),
});

export type TrainingContent = z.infer<typeof trainingContentSchema>;

/** Seeds the saved Plan and every Workout Session, as the content has them. */
export const seedTraining = (
  backend: SceneContext["backend"],
  { plan, workoutSessions }: TrainingContent
) => {
  backend.seedPlan({
    description: plan.description,
    experience_level: plan.experience_level,
    frequency: plan.frequency,
    goal: plan.goal,
    id: plan.id,
    is_active: plan.is_active,
    name: plan.name,
    place: plan.place,
    routines: plan.routines.map((routine) => ({
      exercises: routine.exercises.map((exercise) => ({
        id: exercise.id,
        order: exercise.order,
        sets: exercise.sets.map((set) => ({ ...set })),
        slug: exercise.exercise_slug,
      })),
      id: routine.id,
      name: routine.name,
      order: routine.order,
    })),
    workout_duration: plan.workout_duration,
  });

  for (const session of workoutSessions) {
    backend.sessions.push({
      finished_at: session.finished_at,
      id: session.id,
      plan_id: session.plan?.id ?? null,
      routine_id: session.routine?.id ?? null,
      routineName: session.routine?.name ?? "",
      started_at: session.started_at,
    });

    for (const exercise of session.exercises) {
      backend.exercises.push({
        exercise_slug: exercise.exercise_slug,
        id: exercise.id,
        order: exercise.order,
        workout_session_id: session.id,
      });

      for (const set of exercise.sets) {
        backend.sets.push({
          ...set,
          workout_session_exercise_id: exercise.id,
        });
      }
    }
  }
};
