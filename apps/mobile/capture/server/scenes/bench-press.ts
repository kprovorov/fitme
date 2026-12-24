import { exerciseProgress, formatElapsed, isAppLanguage } from "@fitme/core";
import type { AppLanguage, MuscleGroup } from "@fitme/core";
import {
  createI18n,
  formatCount,
  formatNumber,
  setDeviceConventions,
  unitName,
} from "@fitme/i18n";
import type { Translator } from "@fitme/i18n";
import { LibraryBundle } from "@fitme/library-bundle";
import { z } from "zod";

import { athleteContentSchema, startAthlete } from "../athlete";
import { clipFrame, clipPath } from "../exercise-detail";
import { SceneUnavailableError } from "../scene";
import type { CaptureScene, ExpectedElement, LibrarySnapshot } from "../scene";
import { snapshotExercises } from "../snapshot-exercises";
import { seedTraining, trainingContentSchema } from "../training";

const SCENE_ID = "bench-press";

/**
 * The set the Scene's own flow (`flows/scenes/bench-press.yaml`) logs, by
 * its row's number: it taps that row's Log button, which starts the rest.
 */
export const LOGGED_BY_FLOW = 2;

/**
 * Where the clip is held: a frame of the bench press's own clip, as the
 * Exercise detail Scenes hold theirs (`clipFrame`).
 */
export const BENCH_PRESS_FRAME = clipFrame(45);

/** The clip's player (`components/exercises/exercise-video.tsx`). */
const EXERCISE_VIDEO = "exercise-video";

/** The element the clip is drawn in. */
const CLIP_ELEMENT = "clip";

const loggedSetSchema = z.object({
  number: z.int().positive(),
  reps: z.number(),
  weight: z.number(),
});

/** What the Scene reads of its content. */
const contentSchema = athleteContentSchema
  .extend(trainingContentSchema.shape)
  .extend({
    folder: z.string().min(1),
    workoutSessionExercise: z.object({
      exerciseSlug: z.string().min(1),
      expected: z.object({
        currentSet: z.int().positive(),
        inactiveSets: z.array(z.int().positive()),
        loggedSets: z.array(loggedSetSchema),
        rest: z.object({
          durationSeconds: z.int().positive(),
          remainingSeconds: z.int().positive(),
        }),
      }),
      id: z.string().min(1),
      logs: z.array(loggedSetSchema),
      routineId: z.string().min(1),
      starting: z.object({ loggedSets: z.array(loggedSetSchema) }),
      workoutSessionId: z.string().min(1),
    }),
  });

/** A region's two letters, from a folder such as `en-US` or `zh-Hant-TW`. */
const FOLDER_REGION = /-(?<region>[A-Z]{2})$/u;

/** `8 reps at 80 kg`, as VoiceOver reads a set (`lib/set-inputs.ts`). */
const spokenSet = (
  i18n: Translator,
  { reps, weight }: { readonly reps: number; readonly weight: number | null },
  weightLabel: string
) =>
  weight
    ? i18n.t("sets.repsAtWeight", {
        reps: formatCount(i18n, "reps", reps),
        weight: `${formatNumber(i18n, weight)} ${weightLabel}`,
      })
    : formatCount(i18n, "reps", reps);

const refuse = (why: string): never => {
  throw new SceneUnavailableError(`the Scene "${SCENE_ID}" ${why}`);
};

type BenchPressContentData = z.output<typeof contentSchema>;

type SessionSet =
  BenchPressContentData["workoutSessions"][number]["exercises"][number]["sets"][number];

type LoggedSet = z.output<typeof loggedSetSchema>;

/** Whether a set is logged with `logged`'s reps and weight. */
const isLoggedAs = (set: SessionSet | undefined, logged: LoggedSet) =>
  set?.reps_completed === logged.reps && set.weight_completed === logged.weight;

/**
 * Whether a set's untouched Log button logs `logged`: it isn't logged yet,
 * and the button logs its targets.
 */
const logsAs = (set: SessionSet | undefined, logged: LoggedSet) =>
  set?.reps_completed === null &&
  set.reps_recommended === logged.reps &&
  set.weight_recommended === logged.weight;

/** Whether two lists of row numbers are the same, in the same order. */
const sameRows = (wanted: readonly number[], got: readonly number[]) =>
  wanted.length === got.length &&
  wanted.every((number, index) => got[index] === number);

/** Every row's number, from 1. */
const numbersOf = (sets: readonly unknown[]) =>
  sets.map((_set, index) => index + 1);

/**
 * The rows' states after the flow, checked against what the app shows once
 * the flow has logged its set: the sets up to it logged, as seeded and as
 * the flow logs it, the next one current and the rest locked.
 */
const checkedRows = (
  sets: readonly SessionSet[],
  { expected, logs, starting }: BenchPressContentData["workoutSessionExercise"]
) => {
  const logged = new Map(
    [...starting.loggedSets, ...logs].map((set) => [set.number, set])
  );

  const currentSet = LOGGED_BY_FLOW + 1;
  const numbers = numbersOf(sets);

  if (
    expected.currentSet !== currentSet ||
    currentSet > sets.length ||
    !sameRows(
      numbers.filter((number) => number < currentSet),
      expected.loggedSets.map((set) => set.number)
    ) ||
    !expected.loggedSets.every((set) => {
      const shown = logged.get(set.number);

      return (
        shown !== undefined &&
        shown.reps === set.reps &&
        shown.weight === set.weight
      );
    }) ||
    !sameRows(
      numbers.filter((number) => number > currentSet),
      expected.inactiveSets
    )
  ) {
    return refuse(
      "needs every set logged, current or locked as the flow leaves them"
    );
  }

  return {
    loggedRows: new Set(numbers.filter((number) => number < currentSet)),
    lockedRows: new Set(expected.inactiveSets),
  };
};

/**
 * The open session's bench press, the set the flow logs and the rest it
 * starts, each checked against what the flow and the app do: the seeded
 * sets are the content's starting ones, the flow logs set `LOGGED_BY_FLOW`
 * alone at its targets (its untouched Log button), the rest is that set's
 * own and partly gone, and every set is logged, current or locked.
 */
const openBenchPress = ({
  profile,
  workoutSessionExercise: state,
  workoutSessions,
}: BenchPressContentData) => {
  const session = workoutSessions.find(
    ({ id }) => id === state.workoutSessionId
  );

  const exercise = session?.exercises.find(({ id }) => id === state.id);

  // The fake Public API answers weights in the Profile's unit.
  const unit = profile.measurement_system === "metric" ? "kg" : "lbs";

  if (
    session === undefined ||
    session.finished_at !== null ||
    session.weight_unit !== unit ||
    exercise?.exercise_slug !== state.exerciseSlug
  ) {
    return refuse(`has no open session with ${state.exerciseSlug}`);
  }

  const starting = new Map(
    state.starting.loggedSets.map((set) => [set.number, set])
  );

  // Seeded logged: the starting sets, and only they.
  const seededAsStarting = exercise.sets.every((set, index) => {
    const startingSet = starting.get(index + 1);

    return startingSet === undefined
      ? set.reps_completed === null
      : isLoggedAs(set, startingSet);
  });

  const [logged, ...moreLogs] = state.logs;
  const loggedSet = exercise.sets[LOGGED_BY_FLOW - 1];

  if (
    !seededAsStarting ||
    starting.size !== state.starting.loggedSets.length ||
    logged?.number !== LOGGED_BY_FLOW ||
    moreLogs.length > 0 ||
    loggedSet === undefined ||
    !logsAs(loggedSet, logged)
  ) {
    return refuse(
      `logs set ${LOGGED_BY_FLOW} at its targets through its flow, the sets before it seeded`
    );
  }

  const { rest } = state.expected;

  if (
    loggedSet.rest_recommended !== rest.durationSeconds ||
    rest.remainingSeconds >= rest.durationSeconds
  ) {
    return refuse("needs the logged set's rest, partly gone");
  }

  return {
    ...checkedRows(exercise.sets, state),
    exercise,
    loggedSet,
    rest,
    session,
  };
};

type OpenBenchPress = ReturnType<typeof openBenchPress>;

/**
 * The bench press in the snapshot, with its clip's path, and the element
 * showing each Exercise. The Workout tab under the screen shows every
 * Routine's Exercises, and the Exercise tabs over it every Exercise of the
 * open session, each by its name in the App language, so the snapshot must
 * have them all too.
 */
const snapshotBenchPress = (
  snapshot: LibrarySnapshot,
  appLanguage: AppLanguage,
  { plan, workoutSessionExercise: state }: BenchPressContentData,
  { session }: OpenBenchPress
) => {
  const bundle = LibraryBundle.safeParse(snapshot.bundle);

  const bench = bundle.success
    ? bundle.data.exercises.find(({ slug }) => slug === state.exerciseSlug)
    : undefined;

  if (bench === undefined) {
    return refuse(`has no ${state.exerciseSlug} in the Library snapshot`);
  }

  const videoPath = clipPath(bench.slug, bench.video);

  if (snapshot.lookup(videoPath) === null) {
    return refuse(`has no clip for ${bench.slug} in the Library snapshot`);
  }

  const exerciseElement = snapshotExercises(snapshot, appLanguage);

  const slugs = [
    ...plan.routines.flatMap(({ exercises }) => exercises),
    ...session.exercises,
  ].map(({ exercise_slug: slug }) => slug);

  for (const slug of slugs) {
    exerciseElement(slug);
  }

  return { bench, exerciseElement, videoPath };
};

type ExerciseElement = ReturnType<typeof snapshotExercises>;

/**
 * How many Exercise tabs fit across the screen whole: the "+" ending the row
 * runs off its edge past five, so it isn't expected, and a sixth tab would.
 */
const TABS_ACROSS = 5;

/**
 * The Exercise tabs pinned at the top of the screen
 * (`components/workout-sessions/exercise-tabs.tsx`): one per Exercise of the
 * open session in its order, each its thumbnail, read as its name and how
 * many of its sets are logged, as the app counts them (`exerciseProgress`).
 * The bench press's tab is the selected one, its sets counted as the flow
 * leaves them (set `LOGGED_BY_FLOW` logged too); the others' as seeded.
 */
const tabElements = (
  i18n: Translator,
  { exercise: bench, loggedSet, session }: OpenBenchPress,
  exerciseElement: ExerciseElement
) => {
  if (session.exercises.length > TABS_ACROSS) {
    return refuse(`needs at most ${TABS_ACROSS} Exercises in the open session`);
  }

  return session.exercises
    .toSorted((a, b) => a.order - b.order)
    .map((exercise, index): ExpectedElement => {
      const { element } = exerciseElement(exercise.exercise_slug);

      const { logged, total } = exerciseProgress(
        exercise.id === bench.id
          ? exercise.sets.map((set) =>
              set.id === loggedSet.id
                ? { reps_completed: loggedSet.reps_recommended }
                : set
            )
          : exercise.sets
      );

      return {
        id: `tab-${index + 1}`,
        label: i18n.t("workoutSessionExercise.tab", {
          exercise: element.label,
          logged,
          total,
        }),
        media: element.media,
      };
    });
};

/** What a row shows of its state: its ✓, its Log button or its fields. */
const rowState = (
  i18n: Translator,
  { loggedRows, lockedRows }: OpenBenchPress,
  number: number
): ExpectedElement => {
  const within = `row-${number}`;

  if (loggedRows.has(number)) {
    return {
      id: `logged-${number}`,
      label: i18n.t("sets.row.logged", { order: number }),
      media: [],
      testId: `set-number-${number}`,
      within,
    };
  }

  if (lockedRows.has(number)) {
    return {
      id: `locked-${number}`,
      label: i18n.t("sets.row.repsInput", { order: number }),
      media: [],
      testId: `set-reps-input-${number}`,
      within,
    };
  }

  // Current once the flow has logged the set before it.
  return {
    id: `current-${number}`,
    label: i18n.t("sets.row.log", { order: number }),
    media: [],
    testId: `log-set-button-${number}`,
    within,
  };
};

/**
 * Every row, its Previous set and its state: logged (its ✓), current (its
 * Log button) or locked (its fields).
 */
const rowElements = (
  i18n: Translator,
  open: OpenBenchPress,
  weightLabel: string
) => {
  const previous = new Map(
    open.exercise.previous_sets.map((set) => [set.number, set])
  );

  return open.exercise.sets.flatMap((_set, index): ExpectedElement[] => {
    const number = index + 1;
    const row = `row-${number}`;
    const previousSet = previous.get(number);

    if (previousSet === undefined) {
      return refuse(`needs a Previous set for row ${number}`);
    }

    return [
      { id: row, media: [], testId: `set-row-${number}` },
      {
        id: `previous-${number}`,
        label: i18n.t("sets.previousSet", {
          set: spokenSet(
            i18n,
            {
              reps: previousSet.reps_completed,
              weight: previousSet.weight_completed,
            },
            weightLabel
          ),
        }),
        media: [],
        within: row,
      },
      rowState(i18n, open, number),
    ];
  });
};

/**
 * What tells the rows' states from their neighbours': a Log button on a
 * set that's logged or locked, a ✓ on a locked one.
 */
const absentElements = (
  i18n: Translator,
  { exercise, loggedRows, lockedRows }: OpenBenchPress
) =>
  exercise.sets.flatMap((_set, index): ExpectedElement[] => {
    const number = index + 1;

    const logButton: ExpectedElement = {
      id: `log-button-${number}`,
      label: i18n.t("sets.row.log", { order: number }),
      media: [],
      testId: `log-set-button-${number}`,
    };

    if (loggedRows.has(number)) {
      return [logButton];
    }

    return lockedRows.has(number)
      ? [
          logButton,
          {
            id: `logged-${number}`,
            label: i18n.t("sets.row.logged", { order: number }),
            media: [],
            testId: `set-number-${number}`,
          },
        ]
      : [];
  });

/**
 * The Muscle groups, drawn over the clip's foot on purpose. How to?, at the
 * clip's top, isn't expected: the flow's drag takes it under the Exercise
 * tabs, since the four rows can't clear the rest timer otherwise.
 */
const overClip = (
  i18n: Translator,
  muscleGroups: readonly MuscleGroup[]
): ExpectedElement[] =>
  muscleGroups.map((muscleGroup) => ({
    id: `muscle-group-${muscleGroup}`,
    label: i18n.t(`choices.muscleGroup.${muscleGroup}`),
    media: [],
    over: CLIP_ELEMENT,
  }));

/**
 * The bench press mid-Workout: the Workout Session Exercise screen of the
 * open Upper A session's Barbell Bench Press, from the Scene content in the
 * capture's units. The content seeds its first set logged; the Scene's flow
 * logs the second through its row's own Log button, which starts the rest,
 * and the clock holds once that write is answered, then moves on to the
 * content's time left (`clockHold`). It shows the Exercise tabs, the bench
 * press's at two of four, the four rows with their Previous sets, the two
 * logged, the third current and the fourth locked, the rest's countdown and
 * the clip held at its frame, its top under the tabs.
 */
export const scene: CaptureScene = {
  id: SCENE_ID,
  prepare: ({ backend, capture, content, library, origin, serveLibrary }) => {
    if (capture === null) {
      return refuse("needs a capture");
    }

    const { appLanguage } = capture;

    if (!isAppLanguage(appLanguage)) {
      return refuse(`has no App language "${appLanguage}"`);
    }

    const parsed = contentSchema.safeParse(content());

    if (!parsed.success) {
      return refuse(`has no complete content in ${appLanguage}`);
    }

    const { data } = parsed;
    const open = openBenchPress(data);
    const snapshot = library();

    const { bench, exerciseElement, videoPath } = snapshotBenchPress(
      snapshot,
      appLanguage,
      data,
      open
    );

    const i18n = createI18n(appLanguage);

    setDeviceConventions(i18n, {
      region: FOLDER_REGION.exec(data.folder)?.groups?.region ?? null,
      uses24hourClock: null,
    });

    const { rest } = open;

    const athlete = startAthlete(data, {
      backend,
      origin,
      route: `/plans/${data.plan.id}/routines/${data.workoutSessionExercise.routineId}/sessions/${open.session.id}/exercises/${open.exercise.id}`,
    });

    seedTraining(backend, data);
    serveLibrary(snapshot);

    return {
      expect: {
        absent: absentElements(i18n, open),
        list: null,
        video: {
          element: CLIP_ELEMENT,
          path: videoPath,
          seconds: BENCH_PRESS_FRAME,
        },
        visible: [
          ...tabElements(i18n, open, exerciseElement),
          { id: CLIP_ELEMENT, media: [], testId: EXERCISE_VIDEO },
          ...overClip(i18n, bench.muscle_groups),
          // The unit the session's weights are in, as its table names it.
          ...rowElements(i18n, open, unitName(i18n, open.session.weight_unit)),
          {
            id: "rest",
            label: i18n.t("sets.rest.left", {
              clock: formatElapsed(rest.remainingSeconds * 1000),
            }),
            media: [],
          },
        ],
      },
      media: athlete.media,
      startup: {
        ...athlete.startup,
        clockHold: {
          advanceSeconds: rest.durationSeconds - rest.remainingSeconds,
          after: {
            method: "PATCH",
            path: `/v1/workout-session-sets/${open.loggedSet.id}`,
          },
        },
        media: { videoSeconds: BENCH_PRESS_FRAME },
      },
    };
  },
};

/** The Scene's content, for a test that builds a sample of its own. */
export type BenchPressContent = z.input<typeof contentSchema>;
