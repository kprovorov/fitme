import { MAX_SETS_PER_EXERCISE } from "@fitme/core/limits";
import {
  plans,
  routineExerciseSets,
  routineExercises,
  workoutExerciseSets,
  workoutExercises,
  workouts,
  routines,
} from "@fitme/db";
import type { Transaction } from "@fitme/db";
import { and, asc, eq, inArray, isNull, max, sql } from "drizzle-orm";

import { lockProfileUnits } from "./profile";
import type { ProfileUnits } from "./profile";
import { readStored } from "./stored-decimals";

/**
 * The Plan Update: the structural changes a finished Workout made to its
 * Routine, which the User can save to the Plan ("Update your plan?"). Preview
 * and apply, run inside `asUser`.
 *
 * Workout Exercises are matched to Routine Exercises by `order`: a slot with
 * only a Routine Exercise was removed, one with only a Workout Exercise was
 * added, and one whose slugs differ was replaced. Those Exercise changes are
 * the whole Plan Update: sets added to or removed from an Exercise that stays
 * are never offered or saved, and the one exception is an Exercise whose every
 * set the User removed, which goes as removed. A replaced or added Exercise
 * takes its targets from the logged sets; nothing never logged is offered.
 */

/** No Plan Update past this many Exercises on either side. */
const MAX_EXERCISES = 50;

/** No Plan Update past this many sets on any one Exercise, on either side. */
const MAX_INPUT_SETS = 100;

/** The rest of a set with no Plan set to take it from. */
const DEFAULT_REST = 90;

interface NamedRef {
  id: string;
  /** A Plan's name may be null; a Routine's never is. */
  name: string | null;
}

/** The Routine a Plan Update changes. */
export type PlanUpdateRoutine = NamedRef;

/** A set the Plan gets, its targets taken from what the User logged. */
export interface PlanUpdateSet {
  reps: number;
  weight: number;
}

export type PlanUpdateChange =
  | {
      exercise_slug: string;
      kind: "replace_exercise";
      replaced_exercise_slug: string;
      sets: PlanUpdateSet[];
    }
  | { exercise_slug: string; kind: "add_exercise"; sets: PlanUpdateSet[] }
  | { exercise_slug: string; kind: "remove_exercise" };

/**
 * The Plan Update of a Workout, in both modes: the Plan and Routine it updates
 * (`null` when the Routine is gone or its Plan soft-deleted), the changes in
 * Routine order (none for an open, unmatchable or already applied Workout), and
 * the unit its weights are stored in.
 */
export interface PlanUpdate {
  changes: PlanUpdateChange[];
  plan: NamedRef | null;
  /** The Routine it updates. */
  routine: PlanUpdateRoutine | null;
  weight_unit: ProfileUnits["weight"];
}

/**
 * A set as the apply writes it: with its rest, which the answer leaves out,
 * and its weight as stored, which the answer rounds.
 */
interface RestedSet {
  reps: number;
  rest: number;
  weight: string;
}

/** A change with the row it applies to and the rests of its sets. */
type PlannedChange =
  | {
      exerciseSlug: string;
      kind: "replace_exercise";
      replacedExerciseSlug: string;
      sets: RestedSet[];
      routineExerciseId: string;
    }
  | { exerciseSlug: string; kind: "add_exercise"; sets: RestedSet[] }
  | {
      exerciseSlug: string;
      kind: "remove_exercise";
      routineExerciseId: string;
    };

interface PerformedSet {
  repsCompleted: number | null;
  weightCompleted: string | null;
}

interface Slot {
  planExercise?: { id: string; sets: RestedSet[]; slug: string };
  workoutExercise?: { sets: PerformedSet[]; slug: string };
}

/** A transaction has one connection; each operation must finish before the next. */
const inSequence = async <T>(
  values: Iterable<T>,
  visit: (value: T) => Promise<void>
) => {
  const iterator = values[Symbol.iterator]();

  const visitNext = async (): Promise<void> => {
    const entry = iterator.next();

    if (entry.done === true) {
      return;
    }

    await visit(entry.value);
    await visitNext();
  };

  await visitNext();
};

/**
 * Whether slots can't be matched: a repeated `order` on either side, or
 * either side past the caps, so the work per call stays bounded. Each check
 * is one indexed count; no row is loaded.
 */
const isUnmatchable = async (
  tx: Transaction,
  workoutId: string,
  routineId: string
) => {
  const {
    rows: [result],
  } = await tx.execute<{ unmatchable: boolean }>(sql`
    select (
      exists (
        select 1 from ${workoutExercises}
        where ${workoutExercises.workoutId} = ${workoutId}
        group by ${workoutExercises.order}
        having count(*) > 1
      ) or exists (
        select 1 from ${routineExercises}
        where ${routineExercises.routineId} = ${routineId}
        group by ${routineExercises.order}
        having count(*) > 1
      ) or (
        select count(*) from ${workoutExercises}
        where ${workoutExercises.workoutId} = ${workoutId}
      ) > ${MAX_EXERCISES} or (
        select count(*) from ${routineExercises}
        where ${routineExercises.routineId} = ${routineId}
      ) > ${MAX_EXERCISES} or exists (
        select 1
        from ${workoutExercises}
        join ${workoutExerciseSets}
          on ${workoutExerciseSets.workoutExerciseId} = ${workoutExercises.id}
        where ${workoutExercises.workoutId} = ${workoutId}
        group by ${workoutExercises.id}
        having count(*) > ${MAX_INPUT_SETS}
      ) or exists (
        select 1
        from ${routineExercises}
        join ${routineExerciseSets}
          on ${routineExerciseSets.routineExerciseId} = ${routineExercises.id}
        where ${routineExercises.routineId} = ${routineId}
        group by ${routineExercises.id}
        having count(*) > ${MAX_INPUT_SETS}
      )
    ) as unmatchable
  `);

  return result?.unmatchable ?? false;
};

/** Both sides' Exercises and sets, by `order` (then id), as slots by `order`. */
const loadSlots = async (
  tx: Transaction,
  workoutId: string,
  routineId: string
): Promise<Slot[]> => {
  // Orders are unique on each side here (isUnmatchable), so one per slot
  const slots = new Map<number, Slot>();

  const slotAt = (order: number) => {
    let slot = slots.get(order);

    if (!slot) {
      slot = {};
      slots.set(order, slot);
    }

    return slot;
  };

  await inSequence(
    [
      async () => {
        const workoutRows = await tx
          .select({
            id: workoutExercises.id,
            order: workoutExercises.order,
            repsCompleted: workoutExerciseSets.repsCompleted,
            setId: workoutExerciseSets.id,
            slug: workoutExercises.exerciseSlug,
            weightCompleted: workoutExerciseSets.weightCompleted,
          })
          .from(workoutExercises)
          .leftJoin(
            workoutExerciseSets,
            eq(workoutExerciseSets.workoutExerciseId, workoutExercises.id)
          )
          .where(eq(workoutExercises.workoutId, workoutId))
          .orderBy(
            asc(workoutExercises.order),
            asc(workoutExercises.id),
            asc(workoutExerciseSets.order),
            asc(workoutExerciseSets.id)
          );

        for (const row of workoutRows) {
          const slot = slotAt(row.order);
          slot.workoutExercise ??= { sets: [], slug: row.slug };

          if (row.setId !== null) {
            slot.workoutExercise.sets.push({
              repsCompleted: row.repsCompleted,
              weightCompleted: row.weightCompleted,
            });
          }
        }
      },
      async () => {
        const planRows = await tx
          .select({
            id: routineExercises.id,
            order: routineExercises.order,
            set: {
              id: routineExerciseSets.id,
              reps: routineExerciseSets.repsRecommended,
              rest: routineExerciseSets.restRecommended,
              weight: routineExerciseSets.weightRecommended,
            },
            slug: routineExercises.exerciseSlug,
          })
          .from(routineExercises)
          .leftJoin(
            routineExerciseSets,
            eq(routineExerciseSets.routineExerciseId, routineExercises.id)
          )
          .where(eq(routineExercises.routineId, routineId))
          .orderBy(
            asc(routineExercises.order),
            asc(routineExercises.id),
            asc(routineExerciseSets.order),
            asc(routineExerciseSets.id)
          );

        for (const row of planRows) {
          const slot = slotAt(row.order);
          slot.planExercise ??= { id: row.id, sets: [], slug: row.slug };

          if (row.set !== null) {
            slot.planExercise.sets.push({
              reps: row.set.reps,
              rest: row.set.rest,
              weight: row.set.weight,
            });
          }
        }
      },
    ],
    async (load) => {
      await load();
    }
  );

  return [...slots.entries()]
    .toSorted(([a], [b]) => a - b)
    .map(([, slot]) => slot);
};

type LoggedSet = PerformedSet & { repsCompleted: number };

const isLogged = (set: PerformedSet): set is LoggedSet =>
  set.repsCompleted !== null;

const weightOf = (set: PerformedSet) => set.weightCompleted ?? "0";

/** The logged sets of an added Exercise, rest 90 s; none logged, `null`. */
const addedSets = (sets: PerformedSet[]): RestedSet[] | null => {
  const logged = sets
    .filter(isLogged)
    .slice(0, MAX_SETS_PER_EXERCISE)
    .map((set) => ({
      reps: set.repsCompleted,
      rest: DEFAULT_REST,
      weight: weightOf(set),
    }));

  return logged.length > 0 ? logged : null;
};

/**
 * A replacement's sets: one per Workout set, logged values as targets
 * (an unlogged set takes the last logged set's), each with the rest of the
 * Plan set at its position (past the Plan's sets, its last one). None logged,
 * `null`.
 */
const replacementSets = (
  sets: PerformedSet[],
  planSets: RestedSet[]
): RestedSet[] | null => {
  const lastLogged = sets.findLast(isLogged);

  if (!lastLogged) {
    return null;
  }

  const lastRest = planSets.at(-1)?.rest;

  return sets.slice(0, MAX_SETS_PER_EXERCISE).map((set, index) => {
    const logged = isLogged(set) ? set : lastLogged;

    return {
      reps: logged.repsCompleted,
      rest: planSets[index]?.rest ?? lastRest ?? DEFAULT_REST,
      weight: weightOf(logged),
    };
  });
};

const planChange = ({
  planExercise,
  workoutExercise,
}: Slot): PlannedChange | null => {
  if (planExercise && !workoutExercise) {
    return {
      exerciseSlug: planExercise.slug,
      kind: "remove_exercise",
      routineExerciseId: planExercise.id,
    };
  }

  if (workoutExercise && !planExercise) {
    const sets = addedSets(workoutExercise.sets);

    return (
      sets && {
        exerciseSlug: workoutExercise.slug,
        kind: "add_exercise",
        sets,
      }
    );
  }

  if (!(planExercise && workoutExercise)) {
    return null;
  }

  if (workoutExercise.slug !== planExercise.slug) {
    const sets = replacementSets(workoutExercise.sets, planExercise.sets);

    return (
      sets && {
        exerciseSlug: workoutExercise.slug,
        kind: "replace_exercise",
        replacedExerciseSlug: planExercise.slug,
        sets,
        routineExerciseId: planExercise.id,
      }
    );
  }

  // The same Exercise: its sets are never offered, but one whose every set
  // was removed goes as removed
  return workoutExercise.sets.length === 0 && planExercise.sets.length > 0
    ? {
        exerciseSlug: planExercise.slug,
        kind: "remove_exercise",
        routineExerciseId: planExercise.id,
      }
    : null;
};

const insertSets = (
  tx: Transaction,
  routineExerciseId: string,
  firstOrder: number,
  sets: RestedSet[]
) =>
  tx.insert(routineExerciseSets).values(
    sets.map((set, index) => ({
      order: firstOrder + index,
      repsRecommended: set.reps,
      restRecommended: set.rest,
      routineExerciseId,
      weightRecommended: set.weight,
    }))
  );

/**
 * Writes the changes in this order: replacements, then removals with the
 * remaining Exercises renumbered from 1, then added Exercises appended; then
 * stamps the Workout. A Routine Exercise that stays keeps its sets.
 */
const applyChanges = async (
  tx: Transaction,
  workoutId: string,
  routineId: string,
  changes: PlannedChange[]
) => {
  await inSequence(changes, async (change) => {
    if (change.kind === "replace_exercise") {
      await tx
        .update(routineExercises)
        .set({ exerciseSlug: change.exerciseSlug, updatedAt: sql`now()` })
        .where(eq(routineExercises.id, change.routineExerciseId));
      await tx
        .delete(routineExerciseSets)
        .where(
          eq(routineExerciseSets.routineExerciseId, change.routineExerciseId)
        );
      await insertSets(tx, change.routineExerciseId, 1, change.sets);
    }
  });

  const removed = changes.flatMap((change) =>
    change.kind === "remove_exercise" ? [change.routineExerciseId] : []
  );

  if (removed.length > 0) {
    await tx
      .delete(routineExercises)
      .where(inArray(routineExercises.id, removed));
  }

  await tx.execute(sql`
    with ranked as (
      select
        ${routineExercises.id} as id,
        row_number() over (
          order by ${routineExercises.order}, ${routineExercises.createdAt}, ${routineExercises.id}
        ) as new_order
      from ${routineExercises}
      where ${routineExercises.routineId} = ${routineId}
    )
    update ${routineExercises}
    set "order" = ranked.new_order
    from ranked
    where ${routineExercises.id} = ranked.id
      and ${routineExercises.order} <> ranked.new_order
  `);

  await inSequence(changes, async (change) => {
    if (change.kind !== "add_exercise") {
      return;
    }

    const [last] = await tx
      .select({ order: max(routineExercises.order) })
      .from(routineExercises)
      .where(eq(routineExercises.routineId, routineId));

    const [added] = await tx
      .insert(routineExercises)
      .values({
        exerciseSlug: change.exerciseSlug,
        order: (last?.order ?? 0) + 1,
        routineId,
      })
      .returning({ id: routineExercises.id });

    await insertSets(tx, added.id, 1, change.sets);
  });

  await tx
    .update(workouts)
    .set({ planChangesAppliedAt: sql`now()` })
    .where(eq(workouts.id, workoutId));
};

const sets = (rested: RestedSet[]) =>
  rested.map(({ reps, weight }) => ({ reps, weight: readStored(weight) }));

/** A change as the service answers it: slugs and `{ reps, weight }` sets, no rows or rests. */
const toAnswer = (change: PlannedChange): PlanUpdateChange => {
  switch (change.kind) {
    case "replace_exercise": {
      return {
        exercise_slug: change.exerciseSlug,
        kind: change.kind,
        replaced_exercise_slug: change.replacedExerciseSlug,
        sets: sets(change.sets),
      };
    }

    case "remove_exercise": {
      return { exercise_slug: change.exerciseSlug, kind: change.kind };
    }

    case "add_exercise": {
      return {
        exercise_slug: change.exerciseSlug,
        kind: change.kind,
        sets: sets(change.sets),
      };
    }

    default: {
      throw new Error("Unknown Plan Update change");
    }
  }
};

/**
 * The Plan Update of one of the User's Workouts, applied in `tx` when `apply`
 * is set, or `null` when the User has no such Workout.
 *
 * Locks, in preview too: ROW EXCLUSIVE on `workouts` and the Routine tables in
 * `deleteUserData`'s order (so a call queues behind an account deletion before
 * it holds any row the deletion's cascade needs), then the Profile row
 * (`lockProfileUnits`, for the unit), the Plan row, the Routine row, its
 * Routine Exercise rows and the Workout row (`finishWorkout`'s order). Two
 * concurrent applies serialize on them, and the second sees
 * `plan_changes_applied_at` and answers no changes.
 */
const planUpdate = async (
  tx: Transaction,
  userId: string,
  workoutId: string,
  apply: boolean
): Promise<PlanUpdate | null> => {
  await tx.execute(sql`
    lock table ${workouts}, ${routines}, ${routineExercises},
      ${routineExerciseSets}
    in row exclusive mode
  `);
  const units = await lockProfileUnits(tx, userId);
  const weightUnit = units?.weight ?? "kg";

  const ofUser = and(eq(workouts.id, workoutId), eq(workouts.userId, userId));

  const [workoutRoutine] = await tx
    .select({ routineId: workouts.routineId })
    .from(workouts)
    .where(ofUser);

  if (workoutRoutine === undefined) {
    return null;
  }

  let routine:
    | {
        id: string;
        name: string;
        planId: string;
        planName: string | null;
      }
    | undefined;

  if (workoutRoutine.routineId !== null && workoutRoutine.routineId !== "") {
    await tx
      .select({ id: plans.id })
      .from(plans)
      .where(
        and(
          inArray(
            plans.id,
            tx
              .select({ planId: routines.planId })
              .from(routines)
              .where(eq(routines.id, workoutRoutine.routineId))
          ),
          eq(plans.userId, userId)
        )
      )
      .for("no key update");
    [routine] = await tx
      .select({
        id: routines.id,
        name: routines.name,
        planId: plans.id,
        planName: plans.name,
      })
      .from(routines)
      .innerJoin(plans, eq(plans.id, routines.planId))
      .where(
        and(
          eq(routines.id, workoutRoutine.routineId),
          eq(plans.userId, userId),
          isNull(plans.deletedAt)
        )
      )
      .for("no key update", { of: routines });

    if (routine !== undefined) {
      await tx
        .select({ id: routineExercises.id })
        .from(routineExercises)
        .where(eq(routineExercises.routineId, routine.id))
        .orderBy(asc(routineExercises.id))
        .for("no key update");
    }
  }

  const [workout] = await tx
    .select({
      appliedAt: workouts.planChangesAppliedAt,
      finishedAt: workouts.finishedAt,
      routineId: workouts.routineId,
    })
    .from(workouts)
    .where(ofUser)
    .for("no key update");

  if (workout === undefined) {
    return null;
  }

  // No Routine (deleted, or its Plan soft-deleted), or the Workout moved off it
  // while we waited for the lock
  if (!routine || workout.routineId !== routine.id) {
    return { changes: [], plan: null, routine: null, weight_unit: weightUnit };
  }

  let changes: PlannedChange[] = [];

  if (
    workout.finishedAt !== null &&
    workout.appliedAt === null &&
    !(await isUnmatchable(tx, workoutId, routine.id))
  ) {
    const slots = await loadSlots(tx, workoutId, routine.id);
    changes = slots.flatMap((slot) => planChange(slot) ?? []);

    if (apply) {
      await applyChanges(tx, workoutId, routine.id, changes);
    }
  }

  return {
    changes: changes.map(toAnswer),
    plan: { id: routine.planId, name: routine.planName },
    routine: { id: routine.id, name: routine.name },
    weight_unit: weightUnit,
  };
};

/**
 * The Plan Update of one of the User's Workouts, without writing anything;
 * `null` when the User has no such Workout.
 */
export const previewPlanUpdate = async (
  tx: Transaction,
  userId: string,
  workoutId: string
) => await planUpdate(tx, userId, workoutId, false);

/**
 * Applies the Plan Update of one of the User's Workouts and answers what it
 * applied; `null` when the User has no such Workout. Once applied, both modes
 * answer no changes, so a repeat writes nothing.
 */
export const applyPlanUpdate = async (
  tx: Transaction,
  userId: string,
  workoutId: string
) => await planUpdate(tx, userId, workoutId, true);
