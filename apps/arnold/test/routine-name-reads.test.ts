import type { PlanProposalChanges } from "@fitme/services/plan-proposals";
import type { PlanSummaryWithRoutines } from "@fitme/services/plans";
import { describe, expect, it } from "vitest";

import { savedCounts } from "../agent/lib/plan-proposals";
import { listedPlan, routinesOf } from "../agent/lib/plans";
import { shownSession } from "../agent/lib/workout-sessions";
import { servicesAnswer } from "./routine-names";

/**
 * The services' answers as they stand until the contract of ADR 0029: the
 * old Workout-named key, and its Routine-named twin readable by its name but
 * not enumerable, as `@fitme/services`' `routine-names.ts` puts it.
 */
const withHiddenTwin = <T extends object, K extends string, V>(
  answer: T,
  name: K,
  value: V
) => {
  Object.defineProperty(answer, name, {
    configurable: true,
    enumerable: false,
    value,
    writable: true,
  });

  // SAFETY: `name` was just put on `answer`
  return answer as T & Record<K, V>;
};

const ROUTINES = [
  { cover: null, exercise_count: 1, id: "routine_1", name: "Push", order: 1 },
];

const ROUTINE = { id: "routine_1", name: "Push" };
const PLAN_FIELDS = { id: "plan_1", name: "Push pull" };

const COUNTS = {
  exercisesAdded: 1,
  exercisesRemoved: 0,
  setsAdded: 3,
  setsChanged: 0,
  setsRemoved: 0,
};

/** Each shape the services answer, before and after their contract. */
const shapes = {
  "the old key with its hidden Routine twin": {
    changes: withHiddenTwin(
      withHiddenTwin(
        withHiddenTwin(
          {
            ...COUNTS,
            workoutsAdded: 1,
            workoutsChanged: 2,
            workoutsRemoved: 0,
          },
          "routinesAdded",
          1
        ),
        "routinesChanged",
        2
      ),
      "routinesRemoved",
      0
    ),
    plan: withHiddenTwin(
      { ...PLAN_FIELDS, workouts: ROUTINES },
      "routines",
      ROUTINES
    ),
    session: withHiddenTwin(
      { id: "s_1", workout: ROUTINE },
      "routine",
      ROUTINE
    ),
  },
  "the Routine names only": {
    changes: {
      ...COUNTS,
      routinesAdded: 1,
      routinesChanged: 2,
      routinesRemoved: 0,
    },
    plan: { ...PLAN_FIELDS, routines: ROUTINES },
    session: { id: "s_1", routine: ROUTINE },
  },
};

describe.each(Object.entries(shapes))(
  "reading the services' Routine names from %s",
  (_shape, { changes, plan, session }) => {
    it("reads a Plan's Routines and answers them under `routines` alone", () => {
      expect(routinesOf(plan)).toStrictEqual(ROUTINES);
      expect(
        listedPlan(servicesAnswer<PlanSummaryWithRoutines>(plan))
      ).toStrictEqual({
        ...PLAN_FIELDS,
        routines: ROUTINES,
      });
    });

    it("answers a Workout Session's Routine under `routine` alone", () => {
      expect(shownSession(session, [])).toStrictEqual({
        exercises: [],
        id: "s_1",
        routine: ROUTINE,
      });
    });

    it("reads a saved proposal's Routine counts", () => {
      expect(
        savedCounts(servicesAnswer<PlanProposalChanges>(changes))
      ).toStrictEqual({
        ...COUNTS,
        routinesAdded: 1,
        routinesChanged: 2,
        routinesRemoved: 0,
      });
    });
  }
);

describe("a services answer without its Routine name", () => {
  it("is a bug, never read as the old name", () => {
    expect(() => routinesOf({ routines: undefined })).toThrow(
      "The services answered no `routines`"
    );
    expect(() => shownSession({ id: "s_1", routine: undefined }, [])).toThrow(
      "The services answered no `routine`"
    );
  });
});
