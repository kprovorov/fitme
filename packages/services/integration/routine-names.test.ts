import { randomUUID } from "node:crypto";

import { asUser } from "@fitme/db";
import { afterAll, describe, expect, it } from "vitest";

import { getExerciseHistory } from "../src/exercises";
import { planVersion, savePlanProposal } from "../src/plan-proposals";
import type { PlanProposal } from "../src/plan-proposals";
import { applyPlanUpdate, previewPlanUpdate } from "../src/plan-update";
import {
  activatePlan,
  createPlan,
  getActivePlan,
  getPlan,
  listPlans,
  savePlan,
  updatePlan,
} from "../src/plans";
import type {
  NewPlanWithRoutines,
  PlanChanges,
  PlanDetailWithRoutines,
  PlanRoutine,
  SavedPlanRoutine,
  SavedPlanWithRoutines,
} from "../src/plans";
import {
  finishWorkoutSession,
  getWorkoutSession,
  listWorkoutHistory,
  listWorkoutSessions,
  logSet,
  startWorkoutSession,
  withPersonalRecords,
  withPreviousSets,
} from "../src/workout-sessions";
import { deleteTestUsers } from "./delete-test-users";

/**
 * The Routine names of ADR 0029's expand step on a local Supabase stack via
 * the Supavisor pooler as the fitme login: every Plan write takes its
 * Routines under `routines`, and every answer carries them under the new
 * names beside the old ones, with the same content. Each case has its own
 * made-up Clerk-style User, unique per run.
 */

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const users: string[] = [];

const newUser = (name: string) => {
  const id = `user_svcRoutines${name}${runId}`;
  users.push(id);

  return id;
};

const benchSlug = `test-bench-${runId}`;
const squatSlug = `test-squat-${runId}`;
const rowSlug = `test-row-${runId}`;
const keptCover = randomUUID();
const newCover = randomUUID();

const set = (reps: number, weight: number) => ({
  reps_recommended: reps,
  rest_recommended: 90,
  weight_recommended: weight,
});

const twoRoutines: NewPlanWithRoutines = {
  description: "Two days",
  frequency: 2,
  name: "Routine plan",
  routines: [
    {
      cover: keptCover,
      description: "Upper",
      exercises: [{ exercise_slug: benchSlug, sets: [set(8, 60), set(8, 60)] }],
      name: "Routine A",
    },
    {
      description: "Lower",
      exercises: [{ exercise_slug: squatSlug, sets: [set(5, 100)] }],
      name: "Routine B",
    },
  ],
};

const create = async (userId: string) =>
  await asUser(userId, async (tx) => await createPlan(tx, userId, twoRoutines));

const read = async (userId: string, planId: string) => {
  const plan = await asUser(
    userId,
    async (tx) => await getPlan(tx, userId, planId)
  );

  if (!plan) {
    throw new Error(`Plan ${planId} not found`);
  }

  return plan;
};

/** The Plan's Routines by their name, failing when it answers no `routines`. */
const routinesOf = (plan: PlanDetailWithRoutines): PlanRoutine[] => {
  if (plan.routines === undefined) {
    throw new Error(`Plan ${plan.id} answered no \`routines\``);
  }

  return plan.routines;
};

const names = (plan: PlanDetailWithRoutines) =>
  routinesOf(plan).map((routine) => routine.name);

/** A Routine as read, as the whole-Plan save takes it back. */
const sent = (routine: PlanRoutine): SavedPlanRoutine => ({
  description: routine.description,
  exercises: routine.exercises.map((exercise) => ({
    exercise_slug: exercise.exercise_slug,
    id: exercise.id,
    sets: exercise.sets.map((s) => ({
      id: s.id,
      reps_recommended: s.reps_recommended,
      rest_recommended: s.rest_recommended,
      weight_recommended: s.weight_recommended,
    })),
  })),
  id: routine.id,
  name: routine.name,
});

const routineNamed = (plan: PlanDetailWithRoutines, name: string) => {
  const routine = routinesOf(plan).find((r) => r.name === name);

  if (!routine) {
    throw new Error(`No Routine named ${name}`);
  }

  return routine;
};

describe("Routine names (ADR 0029)", () => {
  afterAll(async () => {
    await deleteTestUsers(users);
  });

  describe("Plan answers", () => {
    it("answers a created Plan's Routines under `routines` and `workouts`, the same list", async () => {
      const owner = newUser("Create");
      const created = await create(owner);

      expect({
        cover: routineNamed(created, "Routine A").cover,
        names: names(created),
        sameList: created.routines === created.workouts,
      }).toStrictEqual({
        cover: keptCover,
        names: ["Routine A", "Routine B"],
        sameList: true,
      });

      const fetched = await read(owner, created.id);

      const active = await asUser(
        owner,
        async (tx) => await getActivePlan(tx, owner)
      );

      expect([fetched.routines, active?.routines]).toStrictEqual([
        created.workouts,
        created.workouts,
      ]);
      // The old shape, unchanged: the twin is read by its name only
      expect(Object.keys(created)).not.toContain("routines");
    });

    it("answers a Plan summary's Routines under `routines` and `workouts`, the same list", async () => {
      const owner = newUser("List");
      await create(owner);

      const [summary] = await asUser(
        owner,
        async (tx) => await listPlans(tx, owner)
      );

      expect(summary?.routines).toStrictEqual(summary?.workouts);
      expect(
        summary?.routines?.map((r) => [r.name, r.exercise_count])
      ).toStrictEqual([
        ["Routine A", 1],
        ["Routine B", 1],
      ]);
    });

    it("answers an activated Plan's Routines under `routines` and `workouts`, the same list", async () => {
      const owner = newUser("Activate");

      const created = await asUser(
        owner,
        async (tx) =>
          await createPlan(tx, owner, twoRoutines, { activate: false })
      );

      const activated = await asUser(
        owner,
        async (tx) => await activatePlan(tx, owner, created.id)
      );

      expect({
        active: activated?.is_active,
        names: activated?.routines?.map((r) => r.name),
        sameList: activated?.routines === activated?.workouts,
      }).toStrictEqual({
        active: true,
        names: ["Routine A", "Routine B"],
        sameList: true,
      });
    });
  });

  describe("Plan writes under `routines`", () => {
    it("replaces every Routine with an update's `routines`", async () => {
      const owner = newUser("Update");
      const created = await create(owner);

      const updated = await asUser(
        owner,
        async (tx) =>
          await updatePlan(tx, owner, created.id, {
            name: "Renamed",
            routines: [
              {
                description: "Pull",
                exercises: [{ exercise_slug: rowSlug, sets: [set(10, 40)] }],
                name: "Routine C",
              },
            ],
          })
      );

      expect(updated?.name).toBe("Renamed");
      expect(updated && names(updated)).toStrictEqual(["Routine C"]);
      expect(updated?.routines).toStrictEqual(updated?.workouts);
      expect(updated?.routines?.[0]?.id).not.toBe(
        routineNamed(created, "Routine A").id
      );
    });

    it("saves the whole Plan from its `routines`, picking new Covers through `coverNewRoutines`", async () => {
      const owner = newUser("Save");
      const created = await create(owner);
      const kept = routineNamed(created, "Routine A");
      const seen: { names: string[]; used: string[] }[] = [];

      const plan: SavedPlanWithRoutines = {
        description: "Saved",
        frequency: 2,
        name: "Saved plan",
        routines: [
          sent(kept),
          {
            exercises: [{ exercise_slug: rowSlug, sets: [set(12, 30)] }],
            name: "Routine C",
          },
        ],
      };

      const result = await asUser(
        owner,
        async (tx) =>
          await savePlan(tx, owner, created.id, plan, {
            coverNewRoutines: (newRoutines, usedCoverIds) => {
              seen.push({
                names: newRoutines.map((r) => r.name),
                used: usedCoverIds,
              });

              return newRoutines.map(() => newCover);
            },
          })
      );

      if (result.status !== "saved") {
        throw new Error(`Expected a save, got ${result.status}`);
      }

      expect(seen).toStrictEqual([{ names: ["Routine C"], used: [keptCover] }]);
      expect(names(result.plan)).toStrictEqual(["Routine A", "Routine C"]);
      expect(result.plan.routines).toStrictEqual(result.plan.workouts);
      expect(routineNamed(result.plan, "Routine A")).toStrictEqual(kept);
      expect(routineNamed(result.plan, "Routine C").cover).toBe(newCover);
    });

    it("saves a Plan Proposal's `routines` and `removedRoutineIds`, counting under both names", async () => {
      const owner = newUser("Proposal");
      const created = await create(owner);
      const changed = sent(routineNamed(created, "Routine A"));
      changed.exercises[0].sets[0].weight_recommended = 65;

      const proposal: PlanProposal = {
        planVersion: planVersion(created),
        removedRoutineIds: [routineNamed(created, "Routine B").id],
        routines: [
          changed,
          {
            exercises: [{ exercise_slug: rowSlug, sets: [set(10, 40)] }],
            name: "Routine C",
          },
        ],
      };

      const result = await asUser(
        owner,
        async (tx) =>
          await savePlanProposal(tx, owner, created.id, proposal, {
            coverNewRoutines: (newRoutines) => newRoutines.map(() => newCover),
          })
      );

      if (result.status !== "saved") {
        throw new Error(`Expected a save, got ${result.status}`);
      }

      const { changes } = result;

      expect(changes).toStrictEqual({
        exercisesAdded: 1,
        exercisesRemoved: 1,
        setsAdded: 1,
        setsChanged: 1,
        setsRemoved: 1,
        workoutsAdded: 1,
        workoutsChanged: 1,
        workoutsRemoved: 1,
      });
      expect([
        changes.routinesAdded,
        changes.routinesChanged,
        changes.routinesRemoved,
      ]).toStrictEqual([1, 1, 1]);

      const after = await read(owner, created.id);

      expect(names(after)).toStrictEqual(["Routine A", "Routine C"]);
      expect(routineNamed(after, "Routine C").cover).toBe(newCover);
    });
  });

  describe("both names at once", () => {
    it("refuses a create sending its Routines under both names, writing nothing", async () => {
      const owner = newUser("CreateBoth");

      const both = { ...twoRoutines, workouts: twoRoutines.routines };

      await expect(
        asUser(
          owner,
          async (tx) =>
            // @ts-expect-error -- the types rule out both names; untyped input could still send them
            await createPlan(tx, owner, both)
        )
      ).rejects.toThrow("not both");
      await expect(
        asUser(owner, async (tx) => await listPlans(tx, owner))
      ).resolves.toStrictEqual([]);
    });

    it("refuses an update sending its Routines under both names, changing nothing", async () => {
      const owner = newUser("UpdateBoth");
      const created = await create(owner);

      const changes: PlanChanges = {
        name: "Renamed",
        routines: [],
        workouts: [],
      };

      await expect(
        asUser(
          owner,
          async (tx) => await updatePlan(tx, owner, created.id, changes)
        )
      ).rejects.toThrow("not both");
      await expect(read(owner, created.id)).resolves.toStrictEqual(created);
    });

    it("refuses a save given both Cover pickers, changing nothing", async () => {
      const owner = newUser("SaveBoth");
      const created = await create(owner);
      const pick = (routines: SavedPlanRoutine[]) => routines.map(() => null);

      await expect(
        asUser(
          owner,
          async (tx) =>
            await savePlan(
              tx,
              owner,
              created.id,
              { frequency: 2, name: "Saved", routines: [] },
              { coverNewRoutines: pick, coverNewWorkouts: pick }
            )
        )
      ).rejects.toThrow("not both");
      await expect(read(owner, created.id)).resolves.toStrictEqual(created);
    });

    it("refuses a Plan Proposal naming a list both ways, changing nothing", async () => {
      const owner = newUser("ProposalBoth");
      const created = await create(owner);
      const removed = routineNamed(created, "Routine B").id;

      await expect(
        asUser(
          owner,
          async (tx) =>
            await savePlanProposal(tx, owner, created.id, {
              planVersion: planVersion(created),
              removedRoutineIds: [removed],
              removedWorkoutIds: [removed],
            })
        )
      ).rejects.toThrow("not both");
      await expect(read(owner, created.id)).resolves.toStrictEqual(created);
    });
  });

  describe("Workout Session answers", () => {
    it("names a Workout Session's Routine under `routine` and `workout`, everywhere it's read", async () => {
      const owner = newUser("Session");
      const created = await create(owner);
      const routine = routineNamed(created, "Routine A");
      const expected = { id: routine.id, name: "Routine A" };

      const started = await asUser(
        owner,
        async (tx) => await startWorkoutSession(tx, routine.id)
      );

      if (started.status !== "started") {
        throw new Error(`Expected a start, got ${started.status}`);
      }

      expect(started.session.routine).toStrictEqual(expected);
      expect(started.session.workout).toStrictEqual(expected);

      const [firstSet] = started.session.exercises[0]?.sets ?? [];

      await asUser(
        owner,
        async (tx) =>
          await logSet(tx, {
            repsCompleted: 8,
            setId: firstSet?.id ?? "",
            weightCompleted: 60,
          })
      );

      const finished = await asUser(
        owner,
        async (tx) => await finishWorkoutSession(tx, started.session.id)
      );

      if (finished.status !== "finished") {
        throw new Error(`Expected a finish, got ${finished.status}`);
      }

      expect(finished.session.routine).toStrictEqual(expected);

      const reads = await asUser(owner, async (tx) => ({
        history: await listWorkoutHistory(tx, { limit: 1 }),
        page: await listWorkoutSessions(tx, {
          limit: 1,
          offset: 0,
          status: "finished",
        }),
        planUpdate: await previewPlanUpdate(tx, owner, started.session.id),
        session: await getWorkoutSession(tx, started.session.id),
        exerciseHistory: await getExerciseHistory(tx, owner, {
          exerciseSlug: benchSlug,
          limit: 1,
          offset: 0,
        }),
      }));

      const session = reads.session ?? started.session;

      const wrapped = await asUser(owner, async (tx) => ({
        applied: await applyPlanUpdate(tx, owner, started.session.id),
        previous: await withPreviousSets(tx, owner, session),
        records: await withPersonalRecords(tx, owner, session),
      }));

      expect({
        applied: [wrapped.applied?.routine, wrapped.applied?.workout],
        previous: wrapped.previous.routine,
        records: wrapped.records.routine,
      }).toStrictEqual({
        applied: [
          { ...expected, cover: keptCover },
          { ...expected, cover: keptCover },
        ],
        previous: expected,
        records: expected,
      });

      const [entry] = reads.exerciseHistory.entries;
      const [summary] = reads.page.sessions;

      expect({
        entry: [entry?.routine, entry?.workout],
        history: [reads.history[0]?.routine, reads.history[0]?.workout],
        planUpdate: [reads.planUpdate?.routine, reads.planUpdate?.workout],
        session: [reads.session?.routine, reads.session?.workout],
        summary: [summary?.routine, summary?.workout],
      }).toStrictEqual({
        entry: [expected, expected],
        history: [expected, expected],
        planUpdate: [
          { ...expected, cover: keptCover },
          { ...expected, cover: keptCover },
        ],
        session: [expected, expected],
        summary: [expected, expected],
      });
    });

    it("answers `routine` as `null` once the Routine is gone, like `workout`", async () => {
      const owner = newUser("Gone");
      const created = await create(owner);

      const started = await asUser(
        owner,
        async (tx) =>
          await startWorkoutSession(tx, routineNamed(created, "Routine B").id)
      );

      if (started.status !== "started") {
        throw new Error(`Expected a start, got ${started.status}`);
      }

      const [firstSet] = started.session.exercises[0]?.sets ?? [];

      await asUser(owner, async (tx) => {
        await logSet(tx, {
          repsCompleted: 5,
          setId: firstSet?.id ?? "",
          weightCompleted: 100,
        });
        await finishWorkoutSession(tx, started.session.id);
        // Every Routine replaced, so the session's Routine is gone
        await updatePlan(tx, owner, created.id, {
          routines: [
            {
              description: "Pull",
              exercises: [{ exercise_slug: rowSlug, sets: [set(10, 40)] }],
              name: "Routine C",
            },
          ],
        });
      });

      const reads = await asUser(owner, async (tx) => ({
        planUpdate: await previewPlanUpdate(tx, owner, started.session.id),
        session: await getWorkoutSession(tx, started.session.id),
      }));

      expect({
        planUpdate: [reads.planUpdate?.routine, reads.planUpdate?.workout],
        session: [reads.session?.routine, reads.session?.workout],
      }).toStrictEqual({
        planUpdate: [null, null],
        session: [null, null],
      });
    });

    it("names the Routine in progress under `routineName` and `workoutName` on a refused start", async () => {
      const owner = newUser("Refused");
      const created = await create(owner);

      const [first, second] = await asUser(owner, async (tx) => [
        await startWorkoutSession(tx, routineNamed(created, "Routine A").id),
        await startWorkoutSession(tx, routineNamed(created, "Routine B").id),
      ]);

      expect(first?.status).toBe("started");
      expect(second).toStrictEqual({
        sessionId: first?.status === "started" ? first.session.id : "",
        status: "session_in_progress",
        workoutName: "Routine A",
      });
      expect(
        second?.status === "session_in_progress" ? second.routineName : null
      ).toBe("Routine A");
    });
  });
});
