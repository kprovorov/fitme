import type { PlanProposalChanges } from "@fitme/services/plan-proposals";
import { describe, expect, it } from "vitest";

import { savedCounts } from "../agent/lib/plan-proposals";
import { shownSession } from "../agent/lib/workout-sessions";
import { servicesAnswer } from "./routine-names";

const ROUTINE = { id: "routine_1", name: "Push" };

const COUNTS = {
  exercisesAdded: 1,
  exercisesRemoved: 0,
  setsAdded: 3,
  setsChanged: 0,
  setsRemoved: 0,
};

describe("reading the services' Routine names (ADR 0029)", () => {
  it("answers a Workout Session's Routine under `routine`", () => {
    expect(shownSession({ id: "s_1", routine: ROUTINE }, [])).toStrictEqual({
      exercises: [],
      id: "s_1",
      routine: ROUTINE,
    });
  });

  it("keeps a gone Routine as `null`", () => {
    expect(shownSession({ id: "s_1", routine: null }, [])).toStrictEqual({
      exercises: [],
      id: "s_1",
      routine: null,
    });
  });

  it("reads a saved proposal's Routine counts", () => {
    const changes = {
      ...COUNTS,
      routinesAdded: 1,
      routinesChanged: 2,
      routinesRemoved: 0,
    };

    expect(
      savedCounts(servicesAnswer<PlanProposalChanges>(changes))
    ).toStrictEqual(changes);
  });
});
