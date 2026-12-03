import { describe, expect, it } from "vitest";

import { routineOnly, routinesOnly } from "../tools/routines.js";

/**
 * An answer as the services give it before their contract (ADR 0029): the
 * old key enumerable, its Routine name a twin no spread or JSON sees.
 */
const beforeContract = <T extends object, K extends string, V>(
  answer: T,
  name: K,
  value: V
): T & Record<K, V> =>
  // SAFETY: defineProperty just put `name` on the object
  Object.defineProperty(answer, name, {
    configurable: true,
    enumerable: false,
    value,
    writable: true,
  }) as T & Record<K, V>;

const ROUTINES = [{ id: "r1", name: "Day A" }];
const ROUTINE = { id: "r1", name: "Day A" };

describe(routinesOnly, () => {
  it("answers the Routines under `routines` alone before the services' contract", () => {
    const plan = beforeContract(
      { id: "p1", name: "Push", workouts: ROUTINES },
      "routines",
      ROUTINES
    );

    expect(routinesOnly(plan)).toStrictEqual({
      id: "p1",
      name: "Push",
      routines: ROUTINES,
    });
  });

  it("answers the Routines under `routines` alone after it", () => {
    expect(
      routinesOnly({ id: "p1", name: "Push", routines: ROUTINES })
    ).toStrictEqual({ id: "p1", name: "Push", routines: ROUTINES });
  });

  it("throws when the services answer no `routines`", () => {
    const plan: { id: string; routines?: unknown[] } = { id: "p1" };

    expect(() => routinesOnly(plan)).toThrow(
      "The services answered no `routines`"
    );
  });
});

describe(routineOnly, () => {
  it("answers the Routine under `routine` alone before the services' contract", () => {
    const session = beforeContract(
      { id: "s1", workout: ROUTINE },
      "routine",
      ROUTINE
    );

    expect(routineOnly(session)).toStrictEqual({ id: "s1", routine: ROUTINE });
  });

  it("keeps a gone Routine as `null`, before the contract and after it", () => {
    const session = beforeContract(
      { id: "s1", workout: null },
      "routine",
      null
    );

    expect(routineOnly(session)).toStrictEqual({ id: "s1", routine: null });
    expect(routineOnly({ id: "s1", routine: null })).toStrictEqual({
      id: "s1",
      routine: null,
    });
  });

  it("leaves out nothing once `routine` is an ordinary property", () => {
    const session = { id: "s1", routine: ROUTINE, workout: "legs" };

    expect(routineOnly(session)).toStrictEqual(session);
  });

  it("throws when the services answer no `routine`", () => {
    const session: { id: string; routine?: unknown } = { id: "s1" };

    expect(() => routineOnly(session)).toThrow(
      "The services answered no `routine`"
    );
  });
});
