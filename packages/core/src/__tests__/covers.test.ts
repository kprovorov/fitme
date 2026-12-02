import { describe, expect, it } from "vitest";

import { pickCovers } from "../covers";
import type { CoverOption, CoverRoutine } from "../covers";
import type { LegacyMuscleGroup } from "../models";

/** A Routine whose Exercises train these muscle groups, in Exercise order. */
const routine = (...exercises: LegacyMuscleGroup[][]): CoverRoutine => ({
  exercises: exercises.map((muscleGroups) => ({ muscleGroups })),
});

const cover = (
  id: string,
  ...muscleGroups: LegacyMuscleGroup[]
): CoverOption => ({
  id,
  muscleGroups,
});

/** Always picks the first candidate. */
const first = () => 0;

/** Always picks the last candidate. */
const last = () => 0.999999;

describe("cover selection", () => {
  it("answers none for every Routine when the Library has no Covers", () => {
    expect(
      pickCovers({
        covers: [],
        random: first,
        routines: [routine(["chest"]), routine()],
      })
    ).toStrictEqual([null, null]);
  });

  it("picks a Cover tagged with the muscle group most Exercises train", () => {
    const covers = [cover("chest-1", "chest"), cover("legs-1", "quadriceps")];

    const legDay = routine(
      ["chest"],
      ["quadriceps"],
      ["quadriceps", "chest"],
      ["quadriceps"]
    );

    expect(
      pickCovers({ covers, random: first, routines: [legDay] })
    ).toStrictEqual(["legs-1"]);
  });

  it("counts a muscle group once per Exercise", () => {
    const covers = [cover("chest-1", "chest"), cover("back-1", "back")];
    const day = routine(["chest", "chest"], ["back"], ["back"]);

    expect(
      pickCovers({ covers, random: first, routines: [day] })
    ).toStrictEqual(["back-1"]);
  });

  it("breaks a tie for the muscle group met first", () => {
    const covers = [cover("back-1", "back"), cover("chest-1", "chest")];
    const day = routine(["chest"], ["back"], ["back", "chest"]);

    expect(pickCovers({ covers, random: last, routines: [day] })).toStrictEqual(
      ["chest-1"]
    );
  });

  it("picks at random among the best candidates", () => {
    const covers = [
      cover("chest-1", "chest"),
      cover("back-1", "back"),
      cover("chest-2", "chest"),
      cover("chest-3", "chest"),
    ];

    const pick = (random: () => number) =>
      pickCovers({ covers, random, routines: [routine(["chest"])] });

    expect(pick(first)).toStrictEqual(["chest-1"]);
    expect(pick(() => 0.5)).toStrictEqual(["chest-2"]);
    expect(pick(last)).toStrictEqual(["chest-3"]);
  });

  it("falls back to the next muscle group when no Cover suits the top one", () => {
    const covers = [cover("back-1", "back"), cover("calves-1", "calves")];
    const day = routine(["glutes"], ["glutes"], ["calves"]);

    expect(pickCovers({ covers, random: last, routines: [day] })).toStrictEqual(
      ["calves-1"]
    );
  });

  it("falls back to any Cover when none suits the Routine's muscle groups", () => {
    const covers = [cover("back-1", "back"), cover("chest-1", "chest")];

    const pick = (random: () => number) =>
      pickCovers({ covers, random, routines: [routine(["glutes"])] });

    expect(pick(first)).toStrictEqual(["back-1"]);
    expect(pick(last)).toStrictEqual(["chest-1"]);
  });

  it("gives a Routine with no Exercises any Cover", () => {
    const covers = [cover("back-1", "back"), cover("chest-1", "chest")];

    expect(
      pickCovers({ covers, random: last, routines: [routine()] })
    ).toStrictEqual(["chest-1"]);
  });

  it("keeps the Routines of one call on different Covers", () => {
    const covers = [
      cover("chest-1", "chest"),
      cover("chest-2", "chest"),
      cover("back-1", "back"),
    ];

    const pushDay = routine(["chest"], ["chest"]);

    expect(
      pickCovers({
        covers,
        random: first,
        routines: [pushDay, pushDay, pushDay],
      })
    ).toStrictEqual(["chest-1", "chest-2", "back-1"]);
  });

  it("prefers a free Cover for the next muscle group over a used one for the top", () => {
    const covers = [cover("chest-1", "chest"), cover("triceps-1", "triceps")];

    const pushDay = routine(
      ["chest"],
      ["chest", "triceps"],
      ["triceps"],
      ["chest"]
    );

    expect(
      pickCovers({ covers, random: first, routines: [pushDay, pushDay] })
    ).toStrictEqual(["chest-1", "triceps-1"]);
  });

  it("avoids Covers the Plan's other Routines already use", () => {
    const covers = [
      cover("chest-1", "chest"),
      cover("chest-2", "chest"),
      cover("chest-3", "chest"),
    ];

    expect(
      pickCovers({
        covers,
        random: first,
        usedCoverIds: ["chest-1", "chest-3"],
        routines: [routine(["chest"])],
      })
    ).toStrictEqual(["chest-2"]);
  });

  it("reuses the least-used Cover once every Cover is used", () => {
    const covers = [
      cover("chest-1", "chest"),
      cover("chest-2", "chest"),
      cover("back-1", "back"),
    ];

    expect(
      pickCovers({
        covers,
        random: first,
        usedCoverIds: ["chest-1", "chest-1", "chest-2", "back-1", "back-1"],
        routines: [routine(["chest"]), routine(["chest"]), routine(["back"])],
      })
    ).toStrictEqual(["chest-2", "chest-1", "back-1"]);
  });

  it("ignores used Cover ids the Library doesn't have", () => {
    const covers = [cover("chest-1", "chest")];

    expect(
      pickCovers({
        covers,
        random: first,
        usedCoverIds: ["gone"],
        routines: [routine(["chest"]), routine(["chest"])],
      })
    ).toStrictEqual(["chest-1", "chest-1"]);
  });

  it("keeps a random source outside [0, 1) on a candidate", () => {
    const covers = [cover("chest-1", "chest"), cover("chest-2", "chest")];

    const pick = (random: () => number) =>
      pickCovers({ covers, random, routines: [routine(["chest"])] });

    expect(pick(() => 1)).toStrictEqual(["chest-2"]);
    expect(pick(() => -1)).toStrictEqual(["chest-1"]);
    expect(pick(() => Number.NaN)).toStrictEqual(["chest-1"]);
  });

  it("counts a Cover listed twice as one", () => {
    const covers = [
      cover("chest-1", "chest"),
      cover("chest-1", "chest"),
      cover("chest-2", "chest"),
    ];

    expect(
      pickCovers({ covers, random: () => 0.6, routines: [routine(["chest"])] })
    ).toStrictEqual(["chest-2"]);
  });
});

describe("cover selection under the old input name", () => {
  const covers = [
    cover("chest-1", "chest"),
    cover("chest-2", "chest"),
    cover("back-1", "back"),
    cover("legs-1", "quadriceps"),
  ];

  const plan = [
    routine(["chest"], ["chest", "triceps"]),
    routine(["back"], ["biceps"]),
    routine(["quadriceps"], ["glutes"]),
    routine(["chest"]),
  ];

  it("picks the same Covers for `workouts` as for `routines`", () => {
    for (const random of [first, () => 0.5, last]) {
      const usedCoverIds = ["chest-1"];

      expect(
        pickCovers({ covers, random, usedCoverIds, workouts: plan })
      ).toStrictEqual(
        pickCovers({ covers, random, routines: plan, usedCoverIds })
      );
    }
  });

  it("refuses both names at once", () => {
    expect(() =>
      // @ts-expect-error: the input takes one name or the other, never both
      pickCovers({ covers, random: first, routines: plan, workouts: plan })
    ).toThrow("pickCovers takes `routines` or `workouts`, not both");
  });

  it("refuses neither name", () => {
    expect(() =>
      // @ts-expect-error: the input needs one name or the other
      pickCovers({ covers, random: first })
    ).toThrow("pickCovers needs `routines` or `workouts`");
  });
});
