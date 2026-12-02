import { createI18n } from "@fitme/i18n";
import { describe, expect, it } from "@jest/globals";

import {
  countPlanChanges,
  exerciseChangesOf,
  formatPlanChange,
  hasPlanUpdate,
  planUpdateSlugs,
} from "../plan-changes";
import type { PlanUpdate, PlanUpdateChange } from "../plan-changes";

const NAMES: Record<string, string> = {
  "bench-press": "Bench Press",
  "dumbbell-press": "Dumbbell Press",
  squat: "Squat",
};

const nameOf = (slug: string) => NAMES[slug] ?? `<${slug}>`;

const i18n = createI18n("en");

const planUpdate = (parts: Partial<PlanUpdate>): PlanUpdate => ({
  changes: [],
  plan: null,
  weight_unit: "kg",
  workout: null,
  ...parts,
});

describe("formatPlanChange", () => {
  it("lists a replacement's sets in kilograms, each Exercise by name", () => {
    expect(
      formatPlanChange(
        {
          exercise_slug: "dumbbell-press",
          kind: "replace_exercise",
          replaced_exercise_slug: "bench-press",
          sets: [
            { reps: 8, weight: 30 },
            { reps: 6, weight: 32.5 },
          ],
        },
        "kg",
        nameOf,
        i18n
      )
    ).toEqual({
      accessibilityLabel:
        "Replace Bench Press with Dumbbell Press: 8 reps at 30 kilograms, 6 reps at 32.5 kilograms",
      text: "Replace Bench Press with Dumbbell Press · 8×30, 6×32.5\u00A0kg",
    });
  });

  it("says pounds for lbs", () => {
    expect(
      formatPlanChange(
        {
          exercise_slug: "squat",
          kind: "add_exercise",
          sets: [{ reps: 1, weight: 225 }],
        },
        "lbs",
        nameOf,
        i18n
      )
    ).toEqual({
      accessibilityLabel: "Add Squat: 1 rep at 225 pounds",
      text: "Add Squat · 1×225\u00A0lbs",
    });
  });

  it("names only the Exercise for a removal", () => {
    expect(
      formatPlanChange(
        { exercise_slug: "bench-press", kind: "remove_exercise" },
        "lbs",
        nameOf,
        i18n
      )
    ).toEqual({
      accessibilityLabel: "Remove Bench Press",
      text: "Remove Bench Press",
    });
  });

  it("shows a bodyweight set as its reps alone, with no unit", () => {
    expect(
      formatPlanChange(
        {
          exercise_slug: "squat",
          kind: "add_exercise",
          sets: [{ reps: 12, weight: 0 }],
        },
        "lbs",
        nameOf,
        i18n
      )
    ).toEqual({
      accessibilityLabel: "Add Squat: 12 reps",
      text: "Add Squat · 12",
    });
  });

  it("puts the unit after the last weighted set when bodyweight sets are mixed in", () => {
    expect(
      formatPlanChange(
        {
          exercise_slug: "squat",
          kind: "add_exercise",
          sets: [
            { reps: 10, weight: 60 },
            { reps: 10, weight: 0 },
          ],
        },
        "kg",
        nameOf,
        i18n
      )
    ).toEqual({
      accessibilityLabel: "Add Squat: 10 reps at 60 kilograms, 10 reps",
      text: "Add Squat · 10×60\u00A0kg, 10",
    });
    expect(
      formatPlanChange(
        {
          exercise_slug: "dumbbell-press",
          kind: "replace_exercise",
          replaced_exercise_slug: "bench-press",
          sets: [
            { reps: 12, weight: 0 },
            { reps: 8, weight: 30 },
            { reps: 6, weight: 32.5 },
            { reps: 15, weight: 0 },
          ],
        },
        "lbs",
        nameOf,
        i18n
      ).text
    ).toBe(
      "Replace Bench Press with Dumbbell Press · 12, 8×30, 6×32.5\u00A0lbs, 15"
    );
  });
});

describe("formatPlanChange in Ukrainian", () => {
  const uk = createI18n("uk");

  it("replaces an Exercise, numbers and units as Ukrainian writes them", () => {
    expect(
      formatPlanChange(
        {
          exercise_slug: "dumbbell-press",
          kind: "replace_exercise",
          replaced_exercise_slug: "bench-press",
          sets: [
            { reps: 8, weight: 30 },
            { reps: 6, weight: 32.5 },
          ],
        },
        "kg",
        nameOf,
        uk
      )
    ).toEqual({
      accessibilityLabel:
        "Замінити «Bench Press» на «Dumbbell Press»: 8 повторень по 30 кілограмів, 6 повторень по 32,5 кілограма",
      text: "Замінити «Bench Press» на «Dumbbell Press» · 8×30, 6×32,5\u00A0кг",
    });
  });

  it("adds an Exercise, in pounds for lbs", () => {
    expect(
      formatPlanChange(
        {
          exercise_slug: "squat",
          kind: "add_exercise",
          sets: [{ reps: 1, weight: 225 }],
        },
        "lbs",
        nameOf,
        uk
      )
    ).toEqual({
      accessibilityLabel: "Додати «Squat»: 1 повторення по 225 фунтів",
      text: "Додати «Squat» · 1×225\u00A0фунт",
    });
  });

  it("removes an Exercise", () => {
    expect(
      formatPlanChange(
        { exercise_slug: "bench-press", kind: "remove_exercise" },
        "kg",
        nameOf,
        uk
      )
    ).toEqual({
      accessibilityLabel: "Видалити «Bench Press»",
      text: "Видалити «Bench Press»",
    });
  });

  it("shows a bodyweight set as its reps alone, mixed with weighted ones", () => {
    expect(
      formatPlanChange(
        {
          exercise_slug: "squat",
          kind: "add_exercise",
          sets: [
            { reps: 10, weight: 62.5 },
            { reps: 12, weight: 0 },
          ],
        },
        "kg",
        nameOf,
        uk
      )
    ).toEqual({
      accessibilityLabel:
        "Додати «Squat»: 10 повторень по 62,5 кілограма, 12 повторень",
      text: "Додати «Squat» · 10×62,5\u00A0кг, 12",
    });
    expect(
      formatPlanChange(
        {
          exercise_slug: "squat",
          kind: "add_exercise",
          sets: [{ reps: 1, weight: 0 }],
        },
        "lbs",
        nameOf,
        uk
      )
    ).toEqual({
      accessibilityLabel: "Додати «Squat»: 1 повторення",
      text: "Додати «Squat» · 1",
    });
  });
});

describe("exerciseChangesOf", () => {
  it("keeps the Exercise changes in order and drops what isn't one", () => {
    const remove: PlanUpdateChange = {
      exercise_slug: "squat",
      kind: "remove_exercise",
    };

    const add: PlanUpdateChange = {
      exercise_slug: "bench-press",
      kind: "add_exercise",
      sets: [{ reps: 8, weight: 60 }],
    };

    expect(
      exerciseChangesOf({
        changes: [
          remove,
          { exercise_slug: "squat", kind: "add_sets", sets: [] },
          add,
        ],
        plan: { id: "plan-1", name: "Strength" },
        routine: null,
        set_removals: [{ exercise_slug: "squat", sets: [] }],
        weight_unit: "lbs",
        workout: null,
      })
    ).toEqual({
      changes: [remove, add],
      plan: { id: "plan-1", name: "Strength" },
      weight_unit: "lbs",
      workout: null,
    });
  });
});

describe("hasPlanUpdate", () => {
  it("asks for Exercise changes, and for none doesn't", () => {
    expect(hasPlanUpdate(planUpdate({}))).toBe(false);
    expect(
      hasPlanUpdate(
        planUpdate({
          changes: [{ exercise_slug: "squat", kind: "remove_exercise" }],
        })
      )
    ).toBe(true);
  });
});

describe("planUpdateSlugs", () => {
  it("lists every Exercise it names, a replacement's both", () => {
    expect(
      planUpdateSlugs(
        planUpdate({
          changes: [
            {
              exercise_slug: "dumbbell-press",
              kind: "replace_exercise",
              replaced_exercise_slug: "bench-press",
              sets: [],
            },
            { exercise_slug: "squat", kind: "remove_exercise" },
          ],
        })
      )
    ).toEqual(["bench-press", "dumbbell-press", "squat"]);
  });
});

describe("countPlanChanges", () => {
  it("counts each Exercise change, zero included", () => {
    expect(
      countPlanChanges(
        planUpdate({
          changes: [
            { exercise_slug: "bench-press", kind: "remove_exercise" },
            { exercise_slug: "squat", kind: "remove_exercise" },
          ],
        })
      )
    ).toEqual({
      add_exercise: 0,
      remove_exercise: 2,
      replace_exercise: 0,
    });
  });
});
