import { MAX_SETS_PER_EXERCISE } from "@fitme/core/limits";
import {
  plans,
  routineExerciseSets,
  routineExercises,
  workoutSessionExerciseSets,
  workoutSessionExercises,
  workoutSessions,
  routines,
} from "@fitme/db";
import type { Transaction } from "@fitme/db";
import { and, asc, eq, inArray, isNull, max, sql } from "drizzle-orm";

import { lockProfileUnits } from "./profile";
import type { ProfileUnits } from "./profile";
import { withTwin } from "./routine-names";

/**
 * The Plan Update: the structural changes a finished Workout Session made to
 * its Routine, which the User can save to the Plan ("Update your plan?").
 * Preview and apply, run inside `asUser`.
 *
 * Workout Session Exercises are matched to Routine Exercises by `order`:
 * a slot with only a Routine Exercise was removed, one with only a Workout
 * Session Exercise was added, and one whose slugs differ was replaced. Those
 * Exercise changes are the whole Plan Update: sets added to or removed from
 * an Exercise that stays are never offered or saved, and the one exception is
 * an Exercise whose every set the User removed, which goes as removed. A
 * replaced or added Exercise takes its targets from the logged sets; nothing
 * never logged is offered.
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

/** The Routine a Plan Update changes, with its Cover id (ADR 0014). */
export interface PlanUpdateRoutine extends NamedRef {
  cover: string | null;
}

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
 * The Plan Update of a Workout Session, in both modes: the Plan and Routine
 * it updates (`null` when the Routine is gone or its Plan soft-deleted), the
 * changes in Routine order (none for an open, unmatchable or already applied
 * Workout Session), and the unit its weights are stored in.
 */
export interface PlanUpdate {
  changes: PlanUpdateChange[];
  plan: NamedRef | null;
  /**
   * The Routine it updates. Always answered, as a twin no spread or JSON sees (`routine-names.ts`); typed optional only so a
   * caller's own fixtures keep compiling until it switches from `workout`
   * (ADR 0029).
   */
  routine?: PlanUpdateRoutine | null;
  weight_unit: ProfileUnits["weight"];
  /** Deprecated: the same as `routine` (ADR 0029). */
  workout: PlanUpdateRoutine | null;
}

/** A set with its rest, which the apply writes and the answer leaves out. */
interface RestedSet extends PlanUpdateSet {
  rest: number;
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

interface SessionSet {
  repsCompleted: number | null;
  weightCompleted: string | null;
}

interface Slot {
  planExercise?: { id: string; sets: RestedSet[]; slug: string };
  sessionExercise?: { sets: SessionSet[]; slug: string };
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
  sessionId: string,
  routineId: string
) => {
  const {
    rows: [result],
  } = await tx.execute<{ unmatchable: boolean }>(sql`
    select (
      exists (
        select 1 from ${workoutSessionExercises}
        where ${workoutSessionExercises.workoutSessionId} = ${sessionId}
        group by ${workoutSessionExercises.order}
        having count(*) > 1
      ) or exists (
        select 1 from ${routineExercises}
        where ${routineExercises.routineId} = ${routineId}
        group by ${routineExercises.order}
        having count(*) > 1
      ) or (
        select count(*) from ${workoutSessionExercises}
        where ${workoutSessionExercises.workoutSessionId} = ${sessionId}
      ) > ${MAX_EXERCISES} or (
        select count(*) from ${routineExercises}
        where ${routineExercises.routineId} = ${routineId}
      ) > ${MAX_EXERCISES} or exists (
        select 1
        from ${workoutSessionExercises}
        join ${workoutSessionExerciseSets}
          on ${workoutSessionExerciseSets.workoutSessionExerciseId} = ${workoutSessionExercises.id}
        where ${workoutSessionExercises.workoutSessionId} = ${sessionId}
        group by ${workoutSessionExercises.id}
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
  sessionId: string,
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
        const sessionRows = await tx
          .select({
            id: workoutSessionExercises.id,
            order: workoutSessionExercises.order,
            repsCompleted: workoutSessionExerciseSets.repsCompleted,
            setId: workoutSessionExerciseSets.id,
            slug: workoutSessionExercises.exerciseSlug,
            weightCompleted: workoutSessionExerciseSets.weightCompleted,
          })
          .from(workoutSessionExercises)
          .leftJoin(
            workoutSessionExerciseSets,
            eq(
              workoutSessionExerciseSets.workoutSessionExerciseId,
              workoutSessionExercises.id
            )
          )
          .where(eq(workoutSessionExercises.workoutSessionId, sessionId))
          .orderBy(
            asc(workoutSessionExercises.order),
            asc(workoutSessionExercises.id),
            asc(workoutSessionExerciseSets.order),
            asc(workoutSessionExerciseSets.id)
          );

        for (const row of sessionRows) {
          const slot = slotAt(row.order);
          slot.sessionExercise ??= { sets: [], slug: row.slug };

          if (row.setId !== null) {
            slot.sessionExercise.sets.push({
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
              weight: Number(row.set.weight),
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

type LoggedSet = SessionSet & { repsCompleted: number };

const isLogged = (set: SessionSet): set is LoggedSet =>
  set.repsCompleted !== null;

const weightOf = (set: SessionSet) => Number(set.weightCompleted ?? 0);

/** The logged sets of an added Exercise, rest 90 s; none logged, `null`. */
const addedSets = (sets: SessionSet[]): RestedSet[] | null => {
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
 * A replacement's sets: one per Workout Session set, logged values as targets
 * (an unlogged set takes the last logged set's), each with the rest of the
 * Plan set at its position (past the Plan's sets, its last one). None logged,
 * `null`.
 */
const replacementSets = (
  sets: SessionSet[],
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
  sessionExercise,
}: Slot): PlannedChange | null => {
  if (planExercise && !sessionExercise) {
    return {
      exerciseSlug: planExercise.slug,
      kind: "remove_exercise",
      routineExerciseId: planExercise.id,
    };
  }

  if (sessionExercise && !planExercise) {
    const sets = addedSets(sessionExercise.sets);

    return (
      sets && {
        exerciseSlug: sessionExercise.slug,
        kind: "add_exercise",
        sets,
      }
    );
  }

  if (!(planExercise && sessionExercise)) {
    return null;
  }

  if (sessionExercise.slug !== planExercise.slug) {
    const sets = replacementSets(sessionExercise.sets, planExercise.sets);

    return (
      sets && {
        exerciseSlug: sessionExercise.slug,
        kind: "replace_exercise",
        replacedExerciseSlug: planExercise.slug,
        sets,
        routineExerciseId: planExercise.id,
      }
    );
  }

  // The same Exercise: its sets are never offered, but one whose every set
  // was removed goes as removed
  return sessionExercise.sets.length === 0 && planExercise.sets.length > 0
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
      weightRecommended: String(set.weight),
    }))
  );

/**
 * Writes the changes in this order: replacements, then removals with the
 * remaining Exercises renumbered from 1, then added Exercises appended; then
 * stamps the Workout Session. A Routine Exercise that stays keeps its sets.
 */
const applyChanges = async (
  tx: Transaction,
  sessionId: string,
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
    .update(workoutSessions)
    .set({ planChangesAppliedAt: sql`now()` })
    .where(eq(workoutSessions.id, sessionId));
};

const sets = (rested: RestedSet[]) =>
  rested.map(({ reps, weight }) => ({ reps, weight }));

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
 * The Plan Update of one of the User's Workout Sessions, applied in `tx` when
 * `apply` is set, or `null` when the User has no such Workout Session.
 *
 * Locks, in preview too: ROW EXCLUSIVE on `workout_sessions` and the Routine
 * tables in `deleteUserData`'s order (so a call queues behind
 * an account deletion before it holds any row the deletion's cascade needs),
 * then the Profile row (`lockProfileUnits`, for the unit), the Plan row, the
 * Routine row, its Routine Exercise rows and the Workout Session row
 * (`finishWorkoutSession`'s order). Two concurrent applies serialize on them,
 * and the second sees `plan_changes_applied_at` and answers no changes.
 */
const planUpdate = async (
  tx: Transaction,
  userId: string,
  sessionId: string,
  apply: boolean
): Promise<PlanUpdate | null> => {
  await tx.execute(sql`
    lock table ${workoutSessions}, ${routines}, ${routineExercises},
      ${routineExerciseSets}
    in row exclusive mode
  `);
  const units = await lockProfileUnits(tx, userId);
  const weightUnit = units?.weight ?? "kg";

  const ofUser = and(
    eq(workoutSessions.id, sessionId),
    eq(workoutSessions.userId, userId)
  );

  const [sessionRoutine] = await tx
    .select({ routineId: workoutSessions.routineId })
    .from(workoutSessions)
    .where(ofUser);

  if (sessionRoutine === undefined) {
    return null;
  }

  let routine:
    | {
        cover: string | null;
        id: string;
        name: string;
        planId: string;
        planName: string | null;
      }
    | undefined;

  if (sessionRoutine.routineId !== null && sessionRoutine.routineId !== "") {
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
              .where(eq(routines.id, sessionRoutine.routineId))
          ),
          eq(plans.userId, userId)
        )
      )
      .for("no key update");
    [routine] = await tx
      .select({
        cover: routines.cover,
        id: routines.id,
        name: routines.name,
        planId: plans.id,
        planName: plans.name,
      })
      .from(routines)
      .innerJoin(plans, eq(plans.id, routines.planId))
      .where(
        and(
          eq(routines.id, sessionRoutine.routineId),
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

  const [session] = await tx
    .select({
      appliedAt: workoutSessions.planChangesAppliedAt,
      finishedAt: workoutSessions.finishedAt,
      routineId: workoutSessions.routineId,
    })
    .from(workoutSessions)
    .where(ofUser)
    .for("no key update");

  if (session === undefined) {
    return null;
  }

  // No Routine (deleted, or its Plan soft-deleted), or the Workout Session
  // moved off it while we waited for the lock
  if (!routine || session.routineId !== routine.id) {
    return withTwin(
      { changes: [], plan: null, weight_unit: weightUnit, workout: null },
      "routine",
      null
    );
  }

  let changes: PlannedChange[] = [];

  if (
    session.finishedAt !== null &&
    session.appliedAt === null &&
    !(await isUnmatchable(tx, sessionId, routine.id))
  ) {
    const slots = await loadSlots(tx, sessionId, routine.id);
    changes = slots.flatMap((slot) => planChange(slot) ?? []);

    if (apply) {
      await applyChanges(tx, sessionId, routine.id, changes);
    }
  }

  const updated = { cover: routine.cover, id: routine.id, name: routine.name };

  return withTwin(
    {
      changes: changes.map(toAnswer),
      plan: { id: routine.planId, name: routine.planName },
      weight_unit: weightUnit,
      workout: updated,
    },
    "routine",
    updated
  );
};

/**
 * The Plan Update of one of the User's Workout Sessions, without writing
 * anything; `null` when the User has no such Workout Session.
 */
export const previewPlanUpdate = async (
  tx: Transaction,
  userId: string,
  sessionId: string
) => await planUpdate(tx, userId, sessionId, false);

/**
 * Applies the Plan Update of one of the User's Workout Sessions and answers
 * what it applied; `null` when the User has no such Workout Session. Once
 * applied, both modes answer no changes, so a repeat writes nothing.
 */
export const applyPlanUpdate = async (
  tx: Transaction,
  userId: string,
  sessionId: string
) => await planUpdate(tx, userId, sessionId, true);
