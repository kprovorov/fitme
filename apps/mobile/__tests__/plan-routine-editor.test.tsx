/**
 * The Routine editor and the builder's Library picker, on the mounted-screen
 * seam: the real Plan editor, Routine editor, picker, Muscles sheet, draft,
 * hooks and Public API client, with the client's `fetch` swapped for the fake
 * Public API (its Exercise routes serving the Library), so what the Plan
 * editor's one Save writes is read back off the fake's rows. Each pushed
 * route is mounted over the one below it (`test-utils/router-stub.tsx`), so
 * every assertion is scoped with `within`.
 */
import {
  MAX_EXERCISES_PER_ROUTINE,
  MAX_SETS_PER_EXERCISE,
  MAX_ROUTINES_PER_PLAN,
} from "@fitme/core";
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Alert, Dimensions } from "react-native";

import MusclesSheet from "~/app/muscles";
import PlanExercisePickerScreen from "~/app/plans/[planId]/edit/exercise-picker";
import PlanEditorScreen from "~/app/plans/[planId]/edit/index";
import RoutineEditorScreen from "~/app/plans/[planId]/edit/routines/[routineKey]";
import RoutineScreen from "~/app/plans/[planId]/routines/[routineId]/index";
import { EXERCISE_SEARCH_PAGE_SIZE } from "~/hooks/queries/library";
import { NEW_EXERCISE_SET_COUNT } from "~/lib/plan-draft";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import {
  EXERCISES_UNAVAILABLE,
  failExercises,
  fakeExercise,
  serveExercises,
} from "~/test-utils/fake-exercises";
import {
  backend,
  FAKE_USER_ID,
  fakePublicApi,
  fakeExerciseNamed,
  slugOf,
} from "~/test-utils/fake-public-api";
import type { SeedPlan } from "~/test-utils/fake-public-api";
import { InAppLanguage } from "~/test-utils/in-app-language";
import {
  createTestQueryClient,
  settle,
  until,
} from "~/test-utils/query-client";
import {
  PushedRoutes,
  pushedRoutes,
  resetStubRouter,
  stubRouter,
} from "~/test-utils/router-stub";

const mockParams: { current: Record<string, string> } = {
  current: { planId: "plan-1" },
};

const isEditorFocused = { current: true };

jest.mock("expo-router", () => {
  const stub = jest.requireActual<typeof import("~/test-utils/router-stub")>(
    "~/test-utils/router-stub"
  );

  return {
    Link: ({ children }: { children: ReactNode }) => children,
    router: stub.stubRouter,
    Stack: { Screen: stub.StackScreenStub },
    useLocalSearchParams: () => stub.useStubParams(mockParams.current),
    // The Plan editor is the Screen the test drives, so it is the focused
    // one unless a test says otherwise.
    useNavigation: () => ({ isFocused: () => isEditorFocused.current }),
    // The guard blocks the swipe away, which Jest can't make; Cancel asks
    // through `Alert` either way.
    usePreventRemove: () => () => {},
    useRouter: () => ({ ...stub.stubRouter, canGoBack: () => true }),
  };
});

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));

jest.mock("react-native-keyboard-controller", () => ({
  KeyboardAwareScrollView:
    jest.requireActual<typeof import("react-native")>("react-native")
      .ScrollView,
}));

// The real Clerk SDK opens a MessagePort at import, which keeps Jest alive.
jest.mock("~/lib/clerk", () => ({
  getCurrentUserId: () =>
    jest.requireActual<typeof import("~/test-utils/fake-public-api")>(
      "~/test-utils/fake-public-api"
    ).FAKE_USER_ID,
}));

jest.mock("~/components/symbol-image", () => ({ SymbolImage: () => null }));

jest.mock("~/components/exercises/exercise-image", () => () => null);

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

jest.mock("~/components/ui/dropdown-menu", () =>
  jest.requireActual("~/test-utils/dropdown-menu-stub")
);

jest.mock("~/components/ui/select", () =>
  jest.requireActual("~/test-utils/select-stub")
);

const EDITOR_ROUTES = {
  "/muscles": MusclesSheet,
  "/plans/[planId]/edit": PlanEditorScreen,
  "/plans/[planId]/edit/exercise-picker": PlanExercisePickerScreen,
  "/plans/[planId]/edit/routines/[routineKey]": RoutineEditorScreen,
};

const SAVE = "PUT /v1/plans/{id}" as const;

const PLAN: SeedPlan = {
  frequency: 3,
  id: "plan-1",
  is_active: true,
  name: "Full body",
  routines: [
    {
      cover: "cover-1",
      exercises: [
        {
          sets: [
            {
              reps_recommended: 8,
              rest_recommended: 120,
              weight_recommended: 60,
            },
            {
              reps_recommended: 8,
              rest_recommended: 120,
              weight_recommended: 60,
            },
          ],
          slug: "barbell-back-squat",
        },
        { sets: 1, slug: "bench-press" },
      ],
      id: "day-a",
      name: "Day A",
    },
    {
      exercises: [{ sets: 1, slug: "deadlift" }],
      id: "day-b",
      name: "Day B",
    },
    {
      exercises: [{ sets: 1, slug: "pull-up" }],
      id: "day-c",
      name: "Day C",
    },
  ],
};

const LIBRARY = [
  fakeExerciseNamed("Barbell back squat"),
  fakeExerciseNamed("Bench press"),
  fakeExerciseNamed("Deadlift"),
  fakeExerciseNamed("Pull up"),
  fakeExercise("overhead-press", {
    muscle_groups: ["shoulders"],
    name: "Overhead press",
  }),
];

let client: QueryClient;

/** The Plan editor, with every route it pushes mounted over it. */
const openEditor = async (language = "en-US") => {
  client = createTestQueryClient();
  setDeviceLanguages([language]);
  await render(
    <QueryClientProvider client={client}>
      <InAppLanguage>
        <PlanEditorScreen />
        <PushedRoutes screens={EDITOR_ROUTES} />
      </InAppLanguage>
    </QueryClientProvider>
  );
  await settle(client);
};

/** The Routine screen, with the Plan editor mounted once it pushes it. */
const openRoutineScreen = async () => {
  client = createTestQueryClient();
  mockParams.current = { planId: "plan-1", routineId: "day-a" };
  await render(
    <QueryClientProvider client={client}>
      <InAppLanguage>
        <RoutineScreen />
        <PushedRoutes screens={EDITOR_ROUTES} />
      </InAppLanguage>
    </QueryClientProvider>
  );
  await settle(client);
};

/** Presses a control by its spoken label: a header item, or a menu's item. */
const press = async (label: string) => {
  await fireEvent.press(screen.getByLabelText(label));
  await settle(client);
};

const pressButton = async (name: string) => {
  await fireEvent.press(screen.getByRole("button", { name }));
  await settle(client);
};

/** Opens a Routine's editor from the Plan editor's row. */
const openRoutine = async (name: string, label = "Edit") => {
  await press(`${label} ${name}`);
};

/** Leaves the Routine editor, as its native back button does. */
const goBack = async () => {
  await act(() => {
    stubRouter.back();
  });
  await settle(client);
};

/** The Routine editor's subtree, the only place its fields are looked for. */
const editor = () => within(screen.getByTestId("routine-editor"));

/** How many set tables head their weight column `kg` (hidden from VoiceOver). */
const weightColumns = () =>
  editor().queryAllByText("kg", { includeHiddenElements: true }).length;

/** One Exercise card of the Routine editor, by its 1-based place. */
const card = (index = 1) =>
  within(editor().getByTestId(`draft-exercise-${index}`));

const type = async (testID: string, text: string) => {
  await act(() => {
    void fireEvent.changeText(editor().getByTestId(testID), text);
  });
  await settle(client);
};

/** Types into one of the first Exercise's set fields. */
const typeSet = async (testID: string, text: string, exercise = 1) => {
  await act(() => {
    void fireEvent.changeText(card(exercise).getByTestId(testID), text);
  });
  await settle(client);
};

/** Presses a `Button` inside one Exercise's card. */
const pressInCard = async (name: string, exercise = 1) => {
  await fireEvent.press(card(exercise).getByRole("button", { name }));
  await settle(client);
};

const save = async (label = "Save") => {
  await press(label);
};

/** Picks an Exercise in whichever picker is open. */
const pick = async (label: string) => {
  await press(label);
};

/** Runs an action from an Exercise's menu in the Routine editor. */
const exerciseAction = async (exercise: string, action: string) => {
  await press(`Actions for ${exercise}`);
  await press(action);
};

const savedPlan = () => backend.plans[0];
const savedRoutine = (index: number) => savedPlan().routines[index];

const savedExercises = (index: number) =>
  savedRoutine(index).exercises.map((exercise) => exercise.slug);

/** A saved Routine Exercise's sets, which a save writes as rows. */
const savedSets = (routine: number, exercise: number) => {
  const { sets } = savedRoutine(routine).exercises[exercise];

  return typeof sets === "number" ? [] : sets;
};

const alerts = () => jest.mocked(Alert.alert).mock.calls;

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, "alert").mockReturnValue(undefined);
  backend.reset();
  backend.seedPlan(structuredClone(PLAN));
  serveExercises(LIBRARY);
  resetStubRouter();
  setDeviceLanguages(["en-US"]);
  mockParams.current = { planId: "plan-1" };
  isEditorFocused.current = true;
});

describe("opening a Routine", () => {
  it("opens the Routine's editor from the Plan editor's row", async () => {
    await openEditor();

    await openRoutine("Day A");

    expect(pushedRoutes().at(-1)?.pathname).toBe(
      "/plans/[planId]/edit/routines/[routineKey]"
    );
    const routine = editor();
    expect(routine.getByTestId("routine-name").props.value).toBe("Day A");
    expect(routine.getByText("Barbell back squat")).toBeTruthy();
    expect(routine.getByText("Bench press")).toBeTruthy();
    // Its first Exercise's two sets, in the Plan's unit.
    expect(card().getByTestId("draft-set-reps-1").props.value).toBe("8");
    expect(card().getByTestId("draft-set-weight-2").props.value).toBe("60");
    expect(card().getByTestId("draft-set-rest-1").props.value).toBe("120");
  });

  it("names an Exercise the Library doesn't know after its slug", async () => {
    backend.reset();
    backend.seedPlan({
      ...structuredClone(PLAN),
      routines: [
        {
          exercises: [{ sets: 1, slug: "sled-push" }],
          id: "day-a",
          name: "Day A",
        },
      ],
    });
    await openEditor();

    await openRoutine("Day A");

    expect(editor().getByText("Sled push")).toBeTruthy();
  });
});

describe("renaming a Routine", () => {
  it("saves the new name, keeping the Routine's id", async () => {
    await openEditor();
    await openRoutine("Day A");

    await type("routine-name", "Push");
    await save();

    expect(savedRoutine(0).name).toBe("Push");
    expect(savedRoutine(0).id).toBe("day-a");
  });

  it("disables Save while the Routine has no name", async () => {
    await openEditor();
    await openRoutine("Day A");

    await type("routine-name", "   ");

    expect(editor().getByText("Enter a routine name")).toBeTruthy();
    expect(screen.getByLabelText("Save")).toBeDisabled();
  });
});

describe("the Exercises of a Routine", () => {
  it("adds one picked from the Library at 3 sets of 10 reps, no weight and 90 s rest", async () => {
    await openEditor();
    await openRoutine("Day A");

    await pressButton("Add Exercise");
    await pick("Add Overhead press");

    const routine = editor();
    expect(routine.getByText("Overhead press")).toBeTruthy();
    expect(pushedRoutes().at(-1)?.pathname).toBe(
      "/plans/[planId]/edit/routines/[routineKey]"
    );

    await save();

    expect(savedExercises(0)).toEqual([
      "barbell-back-squat",
      "bench-press",
      "overhead-press",
    ]);
    expect(savedSets(0, 2)).toEqual([
      expect.objectContaining({
        reps_recommended: 10,
        rest_recommended: 90,
        weight_recommended: 0,
      }),
      expect.objectContaining({ reps_recommended: 10 }),
      expect.objectContaining({ reps_recommended: 10 }),
    ]);
  });

  it("replaces one in place, keeping its id and its set rows", async () => {
    await openEditor();
    await openRoutine("Day A");

    await exerciseAction("Barbell back squat", "Replace Barbell back squat");
    expect(
      screen.getByRole("header", { name: "Replace Exercise" })
    ).toBeTruthy();
    await pick("Replace with Overhead press");

    await save();

    expect(savedExercises(0)).toEqual(["overhead-press", "bench-press"]);
    expect(savedRoutine(0).exercises[0].id).toBe("day-a-e1");
    expect(savedSets(0, 0)).toEqual([
      expect.objectContaining({
        id: "day-a-e1-s1",
        reps_recommended: 8,
        weight_recommended: 60,
      }),
      expect.objectContaining({ id: "day-a-e1-s2" }),
    ]);
  });

  it("removes one, its sets with it", async () => {
    await openEditor();
    await openRoutine("Day A");

    await exerciseAction("Bench press", "Remove Bench press");
    await save();

    expect(savedExercises(0)).toEqual(["barbell-back-squat"]);
  });

  it("reorders them", async () => {
    await openEditor();
    await openRoutine("Day A");

    await exerciseAction("Bench press", "Move Bench press up");
    await save();

    expect(savedExercises(0)).toEqual(["bench-press", "barbell-back-squat"]);
    expect(savedRoutine(0).exercises[0].id).toBe("day-a-e2");
  });

  it("disables Save while a Routine has no Exercise", async () => {
    await openEditor();
    await openRoutine("Day A");

    await exerciseAction("Barbell back squat", "Remove Barbell back squat");
    await exerciseAction("Bench press", "Remove Bench press");

    expect(editor().getByText("Add an exercise to this routine.")).toBeTruthy();
    expect(screen.getByLabelText("Save")).toBeDisabled();
  });
});

describe("the sets of an Exercise", () => {
  it("initializes weights by device region and preserves a partial decimal through a region change", async () => {
    const sets = backend.plans[0]?.routines[0]?.exercises[0]?.sets;

    if (!Array.isArray(sets)) {
      throw new TypeError("Expected seeded planned sets");
    }

    Object.assign(sets[0], { weight_recommended: 60.5 });
    await openEditor("en-DE");
    await openRoutine("Day A");
    expect(card().getByTestId("draft-set-weight-1").props.value).toBe("60,5");

    await typeSet("draft-set-weight-1", "62,");
    await act(() => setDeviceLanguages(["en-US"]));
    expect(card().getByTestId("draft-set-weight-1").props.value).toBe("62,");
    await typeSet("draft-set-weight-1", "62.5");
    await save();
    expect(savedSets(0, 0)[0].weight_recommended).toBe(62.5);
  });

  it("saves edited reps, weight and rest", async () => {
    await openEditor();
    await openRoutine("Day A");

    await typeSet("draft-set-reps-1", "12");
    await typeSet("draft-set-weight-1", "62,5");
    await typeSet("draft-set-rest-1", "60");
    await save();

    expect(savedSets(0, 0)[0]).toEqual(
      expect.objectContaining({
        reps_recommended: 12,
        rest_recommended: 60,
        weight_recommended: 62.5,
      })
    );
  });

  it("adds a set that copies the one before it", async () => {
    await openEditor();
    await openRoutine("Day A");

    await typeSet("draft-set-reps-2", "5");
    await pressInCard("Add Set");

    expect(card().getByTestId("draft-set-reps-3").props.value).toBe("5");

    await save();

    expect(savedSets(0, 0)).toHaveLength(3);
    expect(savedSets(0, 0)[2]).toEqual(
      expect.objectContaining({
        reps_recommended: 5,
        rest_recommended: 120,
        weight_recommended: 60,
      })
    );
  });

  it("removes a set", async () => {
    await openEditor();
    await openRoutine("Day A");

    await fireEvent.press(card().getByLabelText("Remove set 2"));
    await settle(client);
    await save();

    expect(savedSets(0, 0)).toHaveLength(1);
    expect(savedSets(0, 0)[0].id).toBe("day-a-e1-s1");
  });

  it("disables Save for a target out of bounds, saying what's allowed", async () => {
    await openEditor();
    await openRoutine("Day A");

    await typeSet("draft-set-reps-1", "0");

    expect(
      card().getByText("Reps must be a whole number from 1 to 1000")
    ).toBeTruthy();
    expect(screen.getByLabelText("Save")).toBeDisabled();

    await typeSet("draft-set-reps-1", "10");

    expect(screen.getByLabelText("Save")).not.toBeDisabled();
  });

  it("names the decimals rule for a weight that breaks it, not the range", async () => {
    await openEditor();
    await openRoutine("Day A");

    await typeSet("draft-set-weight-1", "60,555");

    expect(card().getByText("Weight can have at most 2 decimals")).toBeTruthy();
    expect(screen.getByLabelText("Save")).toBeDisabled();
  });

  it("shrinks a long weight to fit its field rather than clipping it", async () => {
    await openEditor();
    await openRoutine("Day A");

    const field = () => card().getByTestId("draft-set-weight-1");

    const fontSize = () =>
      (field().props.style as { fontSize?: number } | undefined)?.fontSize;

    // The weight's field on the narrowest iPhone: twice a third of a row's
    // targets.
    await act(() => {
      void fireEvent(field(), "layout", {
        nativeEvent: { layout: { height: 40, width: 103 } },
      });
    });

    expect(fontSize()).toBeUndefined();

    await typeSet("draft-set-weight-1", "10000.555");

    // Nine characters and the caret, in IBM Plex Mono (0.6 em each), at the
    // text scale the table is drawn at (Jest's window answers 2; the table
    // stops at 1.4).
    const scale = Math.min(Dimensions.get("window").fontScale, 1.4);
    const size = fontSize() ?? Number.NaN;
    expect(size).toBeLessThan(17);
    expect(10 * size * 0.6 * scale).toBeLessThanOrEqual(103 - 10);
    expect(field().props.value).toBe("10000.555");
  });

  it("says why Save is off for a target the Plan was loaded with", async () => {
    // The Plan Update writes a 0 reps target for a set logged with 0 reps.
    backend.reset();
    backend.seedPlan({
      ...structuredClone(PLAN),
      routines: [
        {
          exercises: [
            {
              sets: [
                {
                  reps_recommended: 0,
                  rest_recommended: 90,
                  weight_recommended: 40,
                },
              ],
              slug: "bench-press",
            },
          ],
          id: "day-a",
          name: "Day A",
        },
      ],
    });
    await openEditor();
    await openRoutine("Day A");

    expect(
      card().getByText("Reps must be a whole number from 1 to 1000")
    ).toBeTruthy();
    expect(screen.getByLabelText("Save")).toBeDisabled();
  });
});

describe("what the Plan editor's row says", () => {
  it("names a Routine whose set the save can't take, not just an empty one", async () => {
    await openEditor();
    await openRoutine("Day A");

    await typeSet("draft-set-reps-1", "0");
    await goBack();

    const plan = within(screen.getByTestId("plan-editor"));
    expect(plan.getByText("Check this routine's name and sets")).toBeTruthy();
    expect(screen.getByLabelText("Save")).toBeDisabled();
  });

  it("says an empty Routine needs an Exercise", async () => {
    await openEditor();
    await openRoutine("Day A");

    await exerciseAction("Barbell back squat", "Remove Barbell back squat");
    await exerciseAction("Bench press", "Remove Bench press");
    await goBack();

    const plan = within(screen.getByTestId("plan-editor"));
    expect(plan.getByText("Needs at least one exercise")).toBeTruthy();
  });
});

describe("the limits", () => {
  const seedRoutines = (count: number) =>
    Array.from({ length: count }, (_routine, index) => ({
      exercises: [{ sets: 1, slug: "bench-press" }],
      id: `routine-${index + 1}`,
      name: `Day ${index + 1}`,
    }));

  it("disables Add Set once the Exercise is at its maximum", async () => {
    backend.reset();
    backend.seedPlan({
      ...structuredClone(PLAN),
      routines: [
        {
          exercises: [{ sets: MAX_SETS_PER_EXERCISE, slug: "bench-press" }],
          id: "day-a",
          name: "Day A",
        },
      ],
    });
    await openEditor();
    await openRoutine("Day A");

    expect(card().getByRole("button", { name: "Add Set" })).toBeDisabled();
  });

  it("disables Add Exercise once the Routine is at its maximum", async () => {
    backend.reset();
    backend.seedPlan({
      ...structuredClone(PLAN),
      routines: [
        {
          exercises: Array.from({ length: MAX_EXERCISES_PER_ROUTINE }, () => ({
            sets: 1,
            slug: "bench-press",
          })),
          id: "day-a",
          name: "Day A",
        },
      ],
    });
    await openEditor();
    await openRoutine("Day A");

    expect(screen.getByRole("button", { name: "Add Exercise" })).toBeDisabled();
  });

  it("disables Add Routine once the Plan is at its maximum", async () => {
    backend.reset();
    backend.seedPlan({
      ...structuredClone(PLAN),
      routines: seedRoutines(MAX_ROUTINES_PER_PLAN),
    });
    await openEditor();

    expect(screen.getByRole("button", { name: "Add Routine" })).toBeDisabled();
  });
});

describe("adding a Routine", () => {
  it("adds the next lettered Routine, opens it and saves it with an Exercise", async () => {
    await openEditor();

    await pressButton("Add Routine");

    expect(editor().getByTestId("routine-name").props.value).toBe("Routine D");

    await pressButton("Add Exercise");
    await pick("Add Overhead press");
    await save();

    expect(savedPlan().routines.map((routine) => routine.name)).toEqual([
      "Day A",
      "Day B",
      "Day C",
      "Routine D",
    ]);
    expect(savedRoutine(3).id).not.toBe("");
    expect(savedExercises(3)).toEqual(["overhead-press"]);
    // Only a new Routine takes a Cover; a kept one keeps its own.
    expect(savedRoutine(0).cover).toBe("cover-1");
  });

  it("skips a letter a Routine already uses", async () => {
    backend.reset();
    backend.seedPlan({
      ...structuredClone(PLAN),
      routines: [
        {
          exercises: [{ sets: 1, slug: "bench-press" }],
          id: "day-a",
          name: "Routine B",
        },
      ],
    });
    await openEditor();

    await pressButton("Add Routine");

    expect(editor().getByTestId("routine-name").props.value).toBe("Routine C");
  });

  it("never renames a Routine the User named, Workout A included", async () => {
    backend.reset();
    backend.seedPlan({
      ...structuredClone(PLAN),
      routines: [
        {
          exercises: [{ sets: 1, slug: "bench-press" }],
          id: "day-a",
          name: "Workout A",
        },
      ],
    });
    await openEditor();

    await pressButton("Add Routine");
    await pressButton("Add Exercise");
    await pick("Add Overhead press");
    await save();

    expect(savedPlan().routines.map((routine) => routine.name)).toEqual([
      "Workout A",
      "Routine B",
    ]);
  });
});

describe("Edit Routine on the Routine screen", () => {
  it("opens the Plan editor with that Routine's editor pushed", async () => {
    await openRoutineScreen();

    await press("Edit Routine");

    expect(pushedRoutes().map((route) => route.pathname)).toEqual([
      "/plans/[planId]/edit",
      "/plans/[planId]/edit/routines/[routineKey]",
    ]);
    expect(editor().getByTestId("routine-name").props.value).toBe("Day A");
  });
});

describe("a save that lands while a Screen sits over the editor", () => {
  it("keeps the editor open instead of closing the modal under it", async () => {
    await openEditor();
    await openRoutine("Day A");
    await type("routine-name", "Push");
    // The Routine editor is on top when the answer arrives.
    isEditorFocused.current = false;

    await save();

    expect(savedRoutine(0).name).toBe("Push");
    expect(screen.getByTestId("routine-editor")).toBeTruthy();
    expect(screen.getByTestId("plan-editor")).toBeTruthy();
  });
});

describe("saving twice with the editor still open", () => {
  it("updates the rows the first save created instead of replacing them", async () => {
    await openEditor();
    await pressButton("Add Routine");
    await pressButton("Add Exercise");
    await pick("Add Overhead press");
    // The Routine editor is on top when the first answer arrives.
    isEditorFocused.current = false;

    await save();

    const added = savedRoutine(3);
    expect(added.name).toBe("Routine D");

    const setIds = (
      typeof added.exercises[0].sets === "number" ? [] : added.exercises[0].sets
    ).map((set) => set.id);

    expect(setIds).toHaveLength(NEW_EXERCISE_SET_COUNT);

    // A second Save must keep that Routine, its Cover and its ids: sending
    // it with no id again would delete and recreate it.
    await typeSet("draft-set-reps-1", "12");
    await save();

    expect(fakePublicApi.count(SAVE)).toBe(2);
    expect(savedPlan().routines).toHaveLength(4);
    expect(savedRoutine(3).id).toBe(added.id);
    expect(savedRoutine(3).cover).toBe(added.cover);
    expect(savedRoutine(3).exercises[0].id).toBe(added.exercises[0].id);
    expect(savedSets(3, 0).map((set) => set.id)).toEqual(setIds);
    expect(savedSets(3, 0)[0].reps_recommended).toBe(12);
  });
});

describe("the weight unit", () => {
  it("labels the set rows with the unit the draft's weights are in", async () => {
    await openEditor();
    await openRoutine("Day A");

    expect(weightColumns()).toBeGreaterThan(0);
    expect(
      editor().queryByText("lbs", { includeHiddenElements: true })
    ).toBeNull();
  });

  it("refuses to save targets in the unit before a switch made elsewhere", async () => {
    backend.seedProfile(FAKE_USER_ID);
    await openEditor();
    await openRoutine("Day A");
    await typeSet("draft-set-reps-1", "12");

    // Another device switches the measurement system: the API converts
    // every stored weight, and the next read of the Plan is in `lbs`.
    backend.profiles[0].measurement_system = "us";
    await act(() => {
      void client.invalidateQueries({ queryKey: ["plan"] });
    });
    await settle(client);

    // The draft still reads in `kg`, so its 60 is still 60 kg.
    expect(weightColumns()).toBeGreaterThan(0);
    expect(
      within(screen.getByTestId("plan-editor")).getByText(
        "Your weight units changed on another device, so these targets are in the old one. Close the editor and open it again."
      )
    ).toBeTruthy();
    expect(screen.getByLabelText("Save")).toBeDisabled();

    await save();

    expect(fakePublicApi.count(SAVE)).toBe(0);
    expect(savedSets(0, 0)[0].reps_recommended).toBe(8);
  });
});

describe("a failed save", () => {
  it("says the Library doesn't know an Exercise, keeping the draft", async () => {
    backend.reset();
    backend.seedPlan({
      ...structuredClone(PLAN),
      routines: [
        {
          exercises: [{ sets: 1, slug: "sled-push" }],
          id: "day-a",
          name: "Day A",
        },
      ],
    });
    await openEditor();
    await openRoutine("Day A");
    await type("routine-name", "Push");

    await save();

    expect(
      screen.getByText(
        "This plan has exercises we don't know, so it can't be saved. Replace them and try again."
      )
    ).toBeTruthy();
    expect(editor().getByTestId("routine-name").props.value).toBe("Push");
    expect(savedRoutine(0).name).toBe("Day A");
  });

  it("asks to try again while the Library is unavailable, keeping the draft", async () => {
    await openEditor();
    await openRoutine("Day A");
    await type("routine-name", "Push");
    failExercises(EXERCISES_UNAVAILABLE);

    await save();

    expect(
      screen.getByText("Couldn't check this plan's exercises. Try again.")
    ).toBeTruthy();
    expect(editor().getByTestId("routine-name").props.value).toBe("Push");
    expect(savedRoutine(0).name).toBe("Day A");
  });
});

describe("the picker", () => {
  /** Types in the picker's header search bar and waits past the debounce. */
  const search = async (text: string, shown: string, hidden: string) => {
    await fireEvent.changeText(screen.getByTestId("header-search-bar"), text);
    await until(
      () =>
        !!screen.queryByLabelText(shown) &&
        screen.queryByLabelText(hidden) === null
    );
    await settle(client);
  };

  it("searches the Library as the Library tab does", async () => {
    await openEditor();
    await openRoutine("Day A");
    await pressButton("Add Exercise");

    await search("overhead", "Add Overhead press", "Add Bench press");

    expect(screen.getByLabelText("Add Overhead press")).toBeTruthy();
    expect(screen.queryByLabelText("Add Bench press")).toBeNull();
  });

  it("filters by Muscle group through the Muscles sheet", async () => {
    await openEditor();
    await openRoutine("Day A");
    await pressButton("Add Exercise");

    await pressButton("Muscles");
    await fireEvent.press(screen.getByRole("checkbox", { name: "Shoulders" }));
    await press("Done");

    expect(screen.getByLabelText("Add Overhead press")).toBeTruthy();
    expect(screen.queryByLabelText("Add Bench press")).toBeNull();
  });

  it("asks the Library for the next page as the User nears the end", async () => {
    serveExercises(
      Array.from({ length: 25 }, (_exercise, index) =>
        fakeExercise(`press-${String(index + 10)}`, {
          name: `Press ${String(index + 10)}`,
        })
      )
    );
    await openEditor();
    await openRoutine("Day A");
    await pressButton("Add Exercise");

    // The pages the picker listed (a lookup carries `slugs`, a page doesn't).
    const offsets = () =>
      fakePublicApi.requests
        .filter(
          (request) =>
            request.route === "GET /v1/exercises" &&
            request.query.slugs === undefined
        )
        .map((request) => Number(request.query.offset));

    expect(offsets()).toEqual([0]);

    await act(() => {
      screen.getByTestId("exercises-list").props.onEndReached();
    });
    await until(() => offsets().includes(EXERCISE_SEARCH_PAGE_SIZE));
    await settle(client);

    expect(offsets()).toEqual([0, EXERCISE_SEARCH_PAGE_SIZE]);
  });
});

describe("in Ukrainian", () => {
  it("edits a Routine and its sets in the App language", async () => {
    await openEditor("uk-UA");

    await openRoutine("«Day A»", "Редагувати");

    const routine = editor();
    expect(routine.getByText("Вправи")).toBeTruthy();

    // The set table's headings stay on one line, shrinking to fit their
    // column rather than breaking a word (`відпочи / нок`).
    for (const heading of ["повтори", "відпочинок"]) {
      const { props } = card().getByText(heading, {
        includeHiddenElements: true,
      });

      expect(props.numberOfLines).toBe(1);
      expect(props.adjustsFontSizeToFit).toBe(true);
    }

    await typeSet("draft-set-reps-1", "0");

    expect(
      card().getByText("Повторень має бути цілим числом від 1 до 1000")
    ).toBeTruthy();
    expect(screen.getByLabelText("Зберегти")).toBeDisabled();

    await typeSet("draft-set-reps-1", "12");
    await pressButton("Додати вправу");
    await pick("Додати «Overhead press»");
    await save("Зберегти");

    expect(savedSets(0, 0)[0].reps_recommended).toBe(12);
    expect(savedExercises(0)).toEqual([
      "barbell-back-squat",
      "bench-press",
      slugOf("Overhead press"),
    ]);
  });
});

describe("the alerts", () => {
  it("asks before discarding a Routine's unsaved changes", async () => {
    await openEditor();
    await openRoutine("Day A");
    await type("routine-name", "Push");

    await press("Cancel");

    expect(alerts().at(-1)?.[0]).toBe("Discard changes?");
  });
});
