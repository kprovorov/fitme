/// <reference types="node" />
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { appLanguages } from "../packages/core/src/models.ts";
import {
  ContentError,
  loadSceneContent,
  readContent,
  sceneSnapshot,
} from "./marketing-content.mjs";

const SCRIPT = fileURLToPath(new URL("marketing-content.mjs", import.meta.url));

const CONTENT = fileURLToPath(
  new URL("../marketing/screenshots/content", import.meta.url)
);

const SELECTION = fileURLToPath(
  new URL("../marketing/screenshots/selection.json", import.meta.url)
);

// A made-up address: the real one is a GitHub Actions secret.
const EMAIL = "athlete@example.test";

const ROUTINES = [
  "Upper A — Chest & Back",
  "Lower A — Quad Focus",
  "Upper B — Shoulders & Arms",
  "Lower B — Glutes & Hamstrings",
];

/** @type {Record<string, {appLanguage: string, folder: string}>} */
const CAPTURES = Object.fromEntries(
  Object.entries(JSON.parse(fs.readFileSync(SELECTION, "utf-8")).languages).map(
    ([appLanguage, { folder }]) => [appLanguage, { appLanguage, folder }]
  )
);

/**
 * @param {string} scene A Scene id.
 * @param {string} appLanguage An App language.
 */
const capture = (scene, appLanguage) => ({ ...CAPTURES[appLanguage], scene });

/**
 * @param {string} scene A Scene id.
 * @param {string} appLanguage An App language.
 * @param {string} [contentDir] The content to read.
 */
const load = (scene, appLanguage, contentDir) =>
  loadSceneContent(capture(scene, appLanguage), { contentDir, email: EMAIL });

/** @type {string[]} */
const tempDirs = [];

after(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { force: true, recursive: true });
  }
});

/**
 * A copy of the content to break.
 * @returns {string} Its directory.
 */
const contentCopy = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "marketing-content-"));
  tempDirs.push(dir);
  fs.cpSync(CONTENT, dir, { recursive: true });

  return dir;
};

/**
 * Rewrites one JSON file of a content copy.
 * @param {string} dir The copy.
 * @param {string} file Its file.
 * @param {(value: any) => void} change What to change.
 */
const edit = (dir, file, change) => {
  const target = path.join(dir, file);
  const value = JSON.parse(fs.readFileSync(target, "utf-8"));
  change(value);
  fs.writeFileSync(target, JSON.stringify(value));
};

/** @param {string[]} args Command arguments. */
const run = (args) =>
  spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf-8" });

/**
 * The problems content in `dir` has.
 * @param {string} dir The content.
 */
const problemsOf = (dir) => readContent(dir).problems;

/**
 * A snapshot's open Workout Session, and its finished Upper A one.
 * @param {{workoutSessions: {routine: {name: string}, status: string}[]}} snapshot A snapshot.
 */
const sessionsOf = ({ workoutSessions }) => ({
  open: workoutSessions.find((session) => session.status === "in_progress"),
  upperA: workoutSessions.find(
    (session) =>
      session.status === "finished" &&
      session.routine.name === workoutSessions[0]?.routine.name
  ),
});

void describe("the Plan", () => {
  void test("is the four-day Upper / Lower Split, five different Exercises a Routine", () => {
    const { plan } = load("plan-detail", "en");

    assert.equal(plan.name, "Upper / Lower Split");
    assert.equal(plan.goal, "muscle-gain");
    assert.equal(plan.experience_level, "intermediate");
    assert.equal(plan.place, "gym");
    assert.equal(plan.frequency, 4);
    assert.equal(plan.workout_duration, 60);
    assert.equal(plan.is_active, true);
    assert.deepEqual(
      plan.routines.map((routine) => routine.name),
      ROUTINES
    );

    const slugs = plan.routines.flatMap((routine) =>
      routine.exercises.map((exercise) => exercise.exercise_slug)
    );

    for (const routine of plan.routines) {
      assert.equal(routine.exercises.length, 5, routine.name);
    }

    assert.equal(new Set(slugs).size, 20);
  });

  void test("holds the Exercise detail Scenes' Exercises and the bench press", () => {
    const slugs = new Set(
      load("plan-detail", "en").plan.routines.flatMap((routine) =>
        routine.exercises.map((exercise) => exercise.exercise_slug)
      )
    );

    for (const slug of [
      "barbell-bench-press",
      "barbell-bent-over-row",
      "cable-bar-curl",
      "kettlebell-single-arm-row",
      "machine-pulldown",
    ]) {
      assert.ok(slugs.has(slug), slug);
    }
  });

  void test("Arnold proposes exactly the Plan that's saved, in every App language", () => {
    for (const appLanguage of appLanguages) {
      const { plan } = load("plan-detail", appLanguage);
      const { conversation } = load("arnold-plan-proposal", appLanguage);
      const [call] = conversation?.toolCalls ?? [];

      assert.equal(conversation?.toolCalls.length, 1);
      assert.equal(call?.toolName, "propose_plan");
      assert.deepEqual(call?.input, {
        details: {
          experience_level: plan.experience_level,
          frequency: plan.frequency,
          goal: plan.goal,
          name: plan.name,
          place: plan.place,
          workout_duration: plan.workout_duration,
        },
        routines: plan.routines.map((routine) => ({
          description: "",
          exercises: routine.exercises.map((exercise) => ({
            exercise_slug: exercise.exercise_slug,
            sets: exercise.sets.map((set) => ({
              reps_recommended: set.reps_recommended,
              rest_recommended: set.rest_recommended,
              weight_recommended: set.weight_recommended,
            })),
          })),
          name: routine.name,
        })),
      });
      // A new Plan: no ids anywhere in it.
      assert.doesNotMatch(JSON.stringify(call?.input), /"id"|plan_id/u);
    }
  });
});

void describe("the bench press", () => {
  void test("has four targets of 82.5 kg × 8 with 120 s of rest", () => {
    const { plan } = load("bench-press", "de");
    const bench = plan.routines[0]?.exercises[0];

    assert.equal(bench?.exercise_slug, "barbell-bench-press");
    assert.deepEqual(
      bench?.sets.map((set) => [
        set.weight_recommended,
        set.reps_recommended,
        set.rest_recommended,
      ]),
      [
        [82.5, 8, 120],
        [82.5, 8, 120],
        [82.5, 8, 120],
        [82.5, 8, 120],
      ]
    );
  });

  void test("has Previous sets of 80 kg for 8, 8, 7 and 6 reps from the last session", () => {
    const { open, upperA: previous } = sessionsOf(load("bench-press", "de"));

    assert.equal(previous?.status, "finished");
    assert.equal(open?.status, "in_progress");
    assert.equal(open?.routine.name, "Brust & Rücken");
    assert.deepEqual(open?.exercises[0]?.previous_sets, [
      { number: 1, reps_completed: 8, weight_completed: 80 },
      { number: 2, reps_completed: 8, weight_completed: 80 },
      { number: 3, reps_completed: 7, weight_completed: 80 },
      { number: 4, reps_completed: 6, weight_completed: 80 },
    ]);
    assert.ok(
      Date.parse(previous?.finished_at ?? "") <
        Date.parse(open?.started_at ?? ""),
      "the previous session finished before the open one started"
    );
  });

  void test("starts with set 1 logged and expects sets 1 and 2 logged, 3 current, 4 locked and 1:24 left of 2:00", () => {
    const snapshot = load("bench-press", "de");
    const state = snapshot.workoutSessionExercise;
    const { open } = sessionsOf(snapshot);
    const sets = open?.exercises[0]?.sets ?? [];

    assert.deepEqual(
      sets.map((set) => [set.reps_completed, set.weight_completed]),
      [
        [8, 82.5],
        [null, null],
        [null, null],
        [null, null],
      ]
    );
    assert.ok(sets[0]?.logged_at);
    assert.deepEqual(state?.starting, {
      loggedSets: [{ number: 1, reps: 8, weight: 82.5 }],
    });
    assert.deepEqual(state?.logs, [{ number: 2, reps: 8, weight: 82.5 }]);
    assert.deepEqual(state?.expected, {
      currentSet: 3,
      inactiveSets: [4],
      loggedSets: [
        { number: 1, reps: 8, weight: 82.5 },
        { number: 2, reps: 8, weight: 82.5 },
      ],
      rest: { durationSeconds: 120, remainingSeconds: 84 },
    });
    assert.equal(state?.id, open?.exercises[0]?.id);
    assert.equal(state?.workoutSessionId, open?.id);
  });

  void test("only the bench press Scene has an open Workout Session", () => {
    for (const scene of [
      "plan-detail",
      "library",
      "arnold-warmup",
      "exercise-machine-pulldown",
    ]) {
      const snapshot = load(scene, "en");

      assert.deepEqual(
        snapshot.workoutSessions.map((session) => session.status),
        ["finished", "finished", "finished", "finished"],
        scene
      );
      assert.equal(snapshot.workoutSessionExercise, undefined, scene);
      assert.deepEqual(snapshot.exerciseNotes, [], scene);
    }
  });
});

void describe("the history", () => {
  void test("is one finished session per Routine in the Plan's order, so Upper A is next again", () => {
    const snapshot = load("bench-press", "en");

    const finished = snapshot.workoutSessions.filter(
      (session) => session.status === "finished"
    );

    assert.deepEqual(
      finished.map((session) => session.routine.name),
      ROUTINES
    );
    assert.deepEqual(
      snapshot.plan.routines.map((routine) => [routine.order, routine.name]),
      ROUTINES.map((name, index) => [index + 1, name])
    );
    assert.equal(sessionsOf(snapshot).open?.routine.name, ROUTINES[0]);

    for (const [index, session] of finished.entries()) {
      const next = snapshot.workoutSessions[index + 1];

      assert.ok(
        Date.parse(session.finished_at ?? "") <
          Date.parse(next?.started_at ?? ""),
        `${session.routine.name} finishes before the next session starts`
      );
      assert.ok(
        Date.parse(snapshot.plan.created_at) < Date.parse(session.started_at),
        `${session.routine.name} starts after the Plan was made`
      );
    }
  });

  void test("every Routine reads as the API answers it, with an empty description", () => {
    for (const routine of load("plan-detail", "en").plan.routines) {
      assert.equal(routine.description, "");
    }
  });

  void test("every session, Exercise and set has its own id", () => {
    const snapshot = load("bench-press", "en");

    const ids = snapshot.workoutSessions.flatMap((session) => [
      session.id,
      ...session.exercises.flatMap((exercise) => [
        exercise.id,
        ...exercise.sets.map((set) => set.id),
      ]),
    ]);

    assert.equal(new Set(ids).size, ids.length);
  });

  void test("a bodyweight Previous set has no weight", () => {
    const dir = contentCopy();
    edit(dir, "training.json", (training) => {
      training.plan.routines[0].exercises[4].weightKg = 0;
    });

    const fly = sessionsOf(load("bench-press", "de", dir)).open?.exercises[4];

    assert.equal(fly?.exercise_slug, "cable-pec-fly");
    assert.deepEqual(
      fly?.previous_sets.map((set) => set.weight_completed),
      [null, null, null]
    );
  });

  void test("a history out of the Plan's order is refused", () => {
    const dir = contentCopy();
    edit(dir, "training.json", (training) => {
      training.history.reverse();
    });

    assert.ok(
      problemsOf(dir).includes(
        "training.history: the sessions' Routines are lowerB, upperB, lowerA, upperA, not one per Routine in the Plan's order (upperA, lowerA, upperB, lowerB)"
      )
    );
  });

  void test("overlapping sessions are refused", () => {
    const dir = contentCopy();
    edit(dir, "training.json", (training) => {
      training.history[1].minutesBeforeCapture = 5820;
    });

    assert.ok(
      problemsOf(dir).includes(
        "training.history[1]: starts before the session before it finishes"
      )
    );
  });

  void test("a session before the Plan was made, or an open one before the last finish, is refused", () => {
    const dir = contentCopy();
    edit(dir, "training.json", (training) => {
      training.history[0].minutesBeforeCapture = 60_000;
      training.benchPress.startedMinutesBeforeCapture = 1400;
    });

    const problems = problemsOf(dir);

    assert.ok(
      problems.includes(
        "training.history[0].minutesBeforeCapture: 60000 is not a whole number from 59 to 40320"
      ),
      problems.join("\n")
    );
    assert.ok(
      problems.includes(
        "training.benchPress.startedMinutesBeforeCapture: 1400 is not a whole number from 13 to 1333"
      ),
      problems.join("\n")
    );
  });
});

void describe("the Workout tab", () => {
  void test("is a trained week after the shared history, with Upper A next and nothing open", () => {
    const snapshot = load("workout-tab", "en");
    const shared = load("bench-press", "en");
    const sessions = snapshot.workoutSessions;

    assert.equal(snapshot.capturedAt, "2026-12-19T09:41:00.000Z");
    assert.equal(snapshot.weeklyStreak, 4);
    assert.deepEqual(snapshot.plan, shared.plan);
    assert.deepEqual(sessions.slice(0, 4), shared.workoutSessions.slice(0, 4));
    assert.deepEqual(
      sessions
        .slice(4)
        .map((session) => [
          session.status,
          session.routine.name,
          session.started_at,
        ]),
      [
        ["finished", ROUTINES[0], "2026-12-14T09:27:00.000Z"],
        ["finished", ROUTINES[1], "2026-12-15T08:12:00.000Z"],
        ["finished", ROUTINES[2], "2026-12-17T08:05:00.000Z"],
        ["finished", ROUTINES[3], "2026-12-18T08:30:00.000Z"],
      ]
    );
    // Monday's is the session the bench press Scene has open.
    assert.equal(sessions[4]?.started_at, sessionsOf(shared).open?.started_at);
    assert.deepEqual(
      sessions[4]?.exercises[0]?.previous_sets,
      sessionsOf(shared).open?.exercises[0]?.previous_sets
    );

    const ids = sessions.flatMap((session) => [
      session.id,
      ...session.exercises.flatMap((exercise) => [
        exercise.id,
        ...exercise.sets.map((set) => set.id),
      ]),
    ]);

    assert.equal(new Set(ids).size, ids.length);
  });

  void test("only its own Scene has a streak or another day", () => {
    const snapshot = load("plan-detail", "en");

    assert.equal(snapshot.weeklyStreak, undefined);
    assert.equal(snapshot.capturedAt, "2026-12-14T09:41:00.000Z");
  });

  void test("a session outside its week, a streak longer than the Plan's age or a broken rotation is refused", () => {
    const early = contentCopy();
    edit(early, "training.json", (training) => {
      training.workoutTab.history[0].minutesBeforeCapture = 8000;
      training.workoutTab.weeklyStreak = 5;
    });

    assert.deepEqual(
      problemsOf(early).filter((problem) => problem.startsWith("training.")),
      [
        "training.workoutTab.history[0]: starts before the week of training.workoutTab.capturedAt",
        "training.workoutTab.weeklyStreak: 5 is not a whole number from 1 to 4",
      ]
    );

    const overlapping = contentCopy();
    edit(overlapping, "training.json", (training) => {
      training.workoutTab.capturedAt = "2026-12-13T20:00:00.000Z";
    });

    assert.ok(
      problemsOf(overlapping).includes(
        "training.workoutTab.history[0]: starts before the last session of training.history finishes"
      )
    );

    const unrotated = contentCopy();
    edit(unrotated, "training.json", (training) => {
      training.workoutTab.history.pop();
    });

    assert.ok(
      problemsOf(unrotated).some((problem) =>
        problem.startsWith(
          "training.workoutTab.history: the sessions' Routines are upperA, lowerA, upperB, not"
        )
      )
    );
  });
});

void describe("units", () => {
  void test("US English trains in pounds on US gym increments", () => {
    const snapshot = load("bench-press", "en");
    const { open, upperA: previous } = sessionsOf(snapshot);
    const bench = open?.exercises[0];

    assert.deepEqual(snapshot.units, {
      height: "in",
      measurement_system: "us",
      weight: "lbs",
    });
    assert.equal(snapshot.plan.weight_unit, "lbs");
    assert.equal(bench?.sets[0]?.weight_recommended, 180);
    assert.deepEqual(
      bench?.previous_sets.map((set) => set.weight_completed),
      [175, 175, 175, 175]
    );
    assert.equal(previous?.weight_unit, "lbs");
    assert.deepEqual(snapshot.workoutSessionExercise?.expected.loggedSets, [
      { number: 1, reps: 8, weight: 180 },
      { number: 2, reps: 8, weight: 180 },
    ]);
    assert.deepEqual(
      { height: snapshot.profile.height, weight: snapshot.profile.weight },
      { height: 71, weight: 181 }
    );
  });

  void test("every pound target sits on its load's increment and keeps kilograms' order", () => {
    const { content } = readContent();
    assert.ok(content);
    const lbs = load("plan-detail", "en").plan;
    const kg = load("plan-detail", "de").plan;

    for (const [
      routineIndex,
      routine,
    ] of content.training.plan.routines.entries()) {
      for (const [exerciseIndex, exercise] of routine.exercises.entries()) {
        const increment =
          content.training.units.loads.get(exercise.load)?.lbs ?? 0;

        const pounds =
          lbs.routines[routineIndex]?.exercises[exerciseIndex]?.sets[0]
            ?.weight_recommended ?? -1;

        const kilograms =
          kg.routines[routineIndex]?.exercises[exerciseIndex]?.sets[0]
            ?.weight_recommended;

        assert.equal(kilograms, exercise.weightKg, exercise.slug);
        assert.equal(pounds % increment, 0, `${exercise.slug}: ${pounds} lbs`);
        assert.ok(
          Math.abs(pounds - exercise.weightKg * 2.20462) <= increment / 2,
          `${exercise.slug}: ${exercise.weightKg} kg → ${pounds} lbs`
        );
      }
    }
  });

  void test("a kettlebell is the US bell of the same size", () => {
    const row = load("plan-detail", "en").plan.routines[2]?.exercises.find(
      (exercise) => exercise.exercise_slug === "kettlebell-single-arm-row"
    );

    assert.equal(row?.sets[0]?.weight_recommended, 53);
  });

  void test("every other App language is metric", () => {
    for (const appLanguage of appLanguages.filter(
      (language) => language !== "en"
    )) {
      const snapshot = load("bench-press", appLanguage);

      assert.equal(snapshot.units.weight, "kg", appLanguage);
      assert.equal(snapshot.profile.weight, 82, appLanguage);
      assert.equal(
        sessionsOf(snapshot).open?.exercises[0]?.sets[0]?.weight_recommended,
        82.5,
        appLanguage
      );
    }
  });

  void test("related Scenes show the same numbers", () => {
    for (const appLanguage of appLanguages) {
      const { plan } = load("plan-detail", appLanguage);
      const bench = load("bench-press", appLanguage);

      assert.deepEqual(bench.plan, plan, appLanguage);
      assert.deepEqual(
        sessionsOf(bench).open?.exercises[0]?.sets.map(
          (set) => set.weight_recommended
        ),
        plan.routines[0]?.exercises[0]?.sets.map(
          (set) => set.weight_recommended
        ),
        appLanguage
      );
    }
  });

  void test("a rounding that would merge two weights is refused", () => {
    const dir = contentCopy();
    edit(dir, "training.json", (training) => {
      training.units.loads.barbell.lbs = 10;
    });

    assert.ok(
      problemsOf(dir).some((problem) =>
        problem.includes(
          "barbell-bench-press's 80 kg and 82.5 kg aren't apart in lbs"
        )
      )
    );
  });

  void test("a weight over the Public API's bound in pounds is refused", () => {
    const dir = contentCopy();
    edit(dir, "training.json", (training) => {
      training.plan.routines[1].exercises[1].weightKg = 5000;
    });

    assert.ok(
      problemsOf(dir).includes(
        "training: machine-leg-press's 5000 kg is 11020 lbs, over 10000"
      )
    );
  });

  void test("a kilogram weight off its load's increment is refused", () => {
    const dir = contentCopy();
    edit(dir, "training.json", (training) => {
      training.plan.routines[0].exercises[0].weightKg = 83;
    });

    assert.ok(
      problemsOf(dir).includes(
        "training.plan.routines[0].exercises[0].weightKg: 83 kg is not a multiple of 2.5 kg"
      )
    );
  });
});

void describe("translations", () => {
  void test("every App language has its Plan, Routines and Conversations", () => {
    for (const appLanguage of appLanguages) {
      const { plan } = load("plan-detail", appLanguage);
      const proposal = load("arnold-plan-proposal", appLanguage).conversation;
      const warmup = load("arnold-warmup", appLanguage).conversation;

      for (const text of [
        plan.name,
        ...plan.routines.map((routine) => routine.name),
        proposal?.userMessage,
        proposal?.reply,
        warmup?.userMessage,
        warmup?.reply,
      ]) {
        assert.ok(text && text.trim() === text, `${appLanguage}: ${text}`);
      }
    }
  });

  void test("English is the project's wording", () => {
    assert.equal(
      load("arnold-plan-proposal", "en").conversation?.userMessage,
      "Build me a 4-day gym plan to gain muscle. I have about an hour per workout."
    );
    assert.equal(
      load("arnold-warmup", "en").conversation?.userMessage,
      "What's a good warmup before my upper body workout?"
    );
  });

  void test("the warmup shows two separate Exercise cards", () => {
    for (const appLanguage of appLanguages) {
      const { conversation } = load("arnold-warmup", appLanguage);

      assert.deepEqual(
        conversation?.toolCalls.map((call) => [
          call.toolName,
          call.input,
          call.output,
        ]),
        [
          [
            "show_exercises",
            { exercise_slugs: ["arm-circles-front-back"] },
            { exercise_slugs: ["arm-circles-front-back"] },
          ],
          [
            "show_exercises",
            { exercise_slugs: ["band-external-rotation"] },
            { exercise_slugs: ["band-external-rotation"] },
          ],
        ],
        appLanguage
      );
    }
  });

  void test("a missing App language stops every run", () => {
    const dir = contentCopy();
    fs.rmSync(path.join(dir, "languages", "pt-PT.json"));

    assert.deepEqual(problemsOf(dir), [
      "languages/pt-PT.json: missing; every App language needs its content",
    ]);

    const check = run(["check", "--content", dir]);
    assert.equal(check.status, 1);
    assert.match(check.stderr, /languages\/pt-PT\.json: missing/u);

    // A run of one other language is stopped too.
    const show = run([
      "show",
      "--scene",
      "library",
      "--language",
      "en",
      "--content",
      dir,
    ]);

    assert.equal(show.status, 1);
    assert.equal(show.stdout, "");
  });

  void test("the system's dotfiles aren't content", () => {
    const dir = contentCopy();
    fs.writeFileSync(path.join(dir, "languages", ".DS_Store"), "");

    assert.deepEqual(problemsOf(dir), []);
  });

  void test("a language Fitme doesn't support is refused", () => {
    const dir = contentCopy();
    fs.copyFileSync(
      path.join(dir, "languages", "en.json"),
      path.join(dir, "languages", "ru.json")
    );

    assert.deepEqual(problemsOf(dir), [
      "languages/ru.json: not an App language's content (expected <App language>.json)",
    ]);
  });

  void test("blank, missing, unknown, shared and untranslated text is refused", () => {
    const dir = contentCopy();
    edit(dir, "languages/fr.json", (text) => {
      text.plan.name = " ";
      delete text.plan.routines.lowerB;
      text.plan.routines.upperB = text.plan.routines.upperA;
      text.plan.extra = "x";
    });
    edit(dir, "languages/ja.json", (text) => {
      text.arnold.warmup.reply =
        "Get your shoulders moving before you press. Do 2 rounds of these, about 30 seconds each, then a light set of your first exercise.";
    });

    assert.deepEqual(problemsOf(dir).toSorted(), [
      "languages/fr.json: plan.extra: unknown key",
      "languages/fr.json: plan.name: not text",
      "languages/fr.json: plan.routines.lowerB: missing",
      "languages/fr.json: plan.routines.lowerB: not text",
      "languages/fr.json: plan.routines: two Routines share a name",
      "languages/ja.json: arnold.warmup.reply: still the English text",
    ]);
  });

  void test("a Routine the Plan doesn't have is refused", () => {
    const dir = contentCopy();
    edit(dir, "training.json", (training) => {
      training.plan.routines[3].key = "legs";
      training.history[3].routine = "legs";
      training.workoutTab.history[3].routine = "legs";
    });

    const problems = problemsOf(dir);
    assert.ok(
      problems.includes("languages/en.json: plan.routines.lowerB: unknown key")
    );
    assert.ok(
      problems.includes("languages/en.json: plan.routines.legs: missing")
    );
  });
});

void describe("isolation", () => {
  void test("the email comes from the caller only and is never committed", () => {
    assert.equal(load("library", "en").athlete.email, EMAIL);
    assert.deepEqual(load("library", "en").athlete, {
      email: EMAIL,
      first_name: "Kirill",
      last_name: "Provorov",
    });

    for (const file of fs.readdirSync(CONTENT, { recursive: true })) {
      const target = path.join(CONTENT, String(file));

      if (fs.statSync(target).isFile()) {
        assert.doesNotMatch(
          fs.readFileSync(target, "utf-8"),
          /@/u,
          String(file)
        );
      }
    }

    const show = run(["show", "--scene", "library", "--language", "en"]);
    assert.equal(show.status, 0, show.stderr);
    assert.equal(JSON.parse(show.stdout).athlete.email, undefined);
  });

  void test("no snapshot loads without an email", () => {
    assert.throws(
      () => loadSceneContent(capture("library", "en"), { email: "" }),
      ContentError
    );
  });

  void test("each snapshot is frozen and shares nothing with another", () => {
    const first = load("bench-press", "en");
    const second = load("bench-press", "en");

    assert.notEqual(first, second);
    assert.notEqual(first.plan, second.plan);
    assert.ok(Object.isFrozen(first.plan.routines[0]?.exercises[0]?.sets[0]));
    assert.throws(() => {
      // @ts-expect-error A frozen snapshot can't be changed.
      first.plan.routines[0].name = "Changed";
    }, TypeError);
    assert.equal(second.plan.routines[0]?.name, ROUTINES[0]);
  });

  void test("a Scene's snapshot is the same alone as in a full run", () => {
    const { content } = readContent();
    assert.ok(content);

    const full = Object.values(CAPTURES).flatMap(({ appLanguage }) =>
      ["library", "bench-press"].map((scene) =>
        sceneSnapshot(content, capture(scene, appLanguage))
      )
    );

    assert.deepEqual(
      full.find(
        (snapshot) =>
          snapshot.scene === "bench-press" && snapshot.appLanguage === "uk"
      ),
      sceneSnapshot(content, capture("bench-press", "uk"))
    );
  });
});

void describe("determinism", () => {
  void test("two loads print byte for byte the same", () => {
    const first = run([
      "show",
      "--scene",
      "arnold-plan-proposal",
      "--language",
      "zh-Hant",
    ]);

    const second = run([
      "show",
      "--scene",
      "arnold-plan-proposal",
      "--language",
      "zh-Hant",
    ]);

    assert.equal(first.status, 0, first.stderr);
    assert.equal(first.stdout, second.stdout);
    assert.equal(
      JSON.stringify(load("bench-press", "pl")),
      JSON.stringify(load("bench-press", "pl"))
    );
  });

  void test("ids are uuids, the same in every Scene and App language", () => {
    const english = load("bench-press", "en");
    const korean = load("plan-detail", "ko");

    const uuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

    assert.equal(english.plan.id, korean.plan.id);
    assert.deepEqual(
      english.plan.routines.map((routine) => routine.id),
      korean.plan.routines.map((routine) => routine.id)
    );

    for (const id of JSON.stringify(english).match(/"id":"[^"]+"/gu) ?? []) {
      assert.match(id.slice(6, -1), uuid);
    }
  });

  void test("the history is fixed to the capture instant", () => {
    const snapshot = load("bench-press", "en");
    const { open, upperA: previous } = sessionsOf(snapshot);

    assert.equal(snapshot.capturedAt, "2026-12-14T09:41:00.000Z");
    assert.equal(open?.started_at, "2026-12-14T09:27:00.000Z");
    assert.equal(previous?.started_at, "2026-12-10T08:05:00.000Z");
    assert.equal(previous?.finished_at, "2026-12-10T09:03:00.000Z");
  });
});

void describe("requests", () => {
  /** @returns {Record<string, {thumbnails: string[]}>} The printed requests. */
  const printed = () => {
    const result = run(["requests"]);
    assert.equal(result.status, 0, result.stderr);

    return JSON.parse(result.stdout);
  };

  void test("names the Plan's Exercises for every Scene drawing the Plan", () => {
    const training = JSON.parse(
      fs.readFileSync(path.join(CONTENT, "training.json"), "utf-8")
    );

    /** @type {string[]} */
    const planSlugs = training.plan.routines.flatMap(
      (/** @type {{exercises: {slug: string}[]}} */ routine) =>
        routine.exercises.map(({ slug }) => slug)
    );

    const requests = printed();

    assert.deepEqual(Object.keys(requests).toSorted(), [
      "arnold-plan-proposal",
      "arnold-warmup",
      "bench-press",
      "plan-detail",
      "workout-tab",
    ]);

    for (const scene of [
      "bench-press",
      "plan-detail",
      "arnold-plan-proposal",
      "workout-tab",
    ]) {
      assert.deepEqual(requests[scene], { thumbnails: planSlugs }, scene);
    }

    assert.equal(planSlugs.length, 20);
    assert.deepEqual(requests["arnold-warmup"], {
      thumbnails: training.warmup.exerciseSlugs,
    });
  });

  void test("names only Scenes of the selection, so prepare reads it", () => {
    const selection = JSON.parse(fs.readFileSync(SELECTION, "utf-8"));

    const ids = new Set(
      selection.scenes.map((/** @type {{id: string}} */ scene) => scene.id)
    );

    for (const scene of Object.keys(printed())) {
      assert.ok(ids.has(scene), scene);
    }
  });

  void test("prints nothing for content that fails the check", () => {
    const dir = contentCopy();
    fs.rmSync(path.join(dir, "languages", "uk.json"));

    const result = run(["requests", "--content", dir]);

    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
  });
});

void describe("check", () => {
  void test("passes for every capture of the full run plan", () => {
    const result = run(["check"]);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), "150 captures have their content");
  });

  void test("refuses a bench press Scene showing another Exercise", () => {
    const dir = contentCopy();
    const config = path.join(dir, "selection.json");
    const selection = JSON.parse(fs.readFileSync(SELECTION, "utf-8"));
    selection.scenes[0].exerciseSlug = "barbell-squat";
    fs.writeFileSync(config, JSON.stringify(selection));

    const result = run(["check", "--config", config]);

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /the Scene "bench-press" shows "barbell-squat", its content "barbell-bench-press"/u
    );
  });

  void test("answers its usage to a malformed command", () => {
    for (const args of [
      [],
      ["show", "--scene", "library"],
      ["check", "--scene", "library"],
      ["requests", "--language", "en"],
      ["requests", "extra"],
      ["show", "--scene", "library,bench-press", "--language", "en"],
      ["show", "--scene", "library", "--language", "en,uk"],
      ["plan"],
    ]) {
      const result = run(args);

      assert.equal(result.status, 2, args.join(" "));
      assert.match(result.stderr, /^Usage:/u);
    }
  });
});
