/// <reference types="node" />
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const scripts = import.meta.dirname;
const root = path.resolve(scripts, "../../../..");
const migrations = "packages/supabase/supabase/migrations";
const outputDirectory = /generated model\/configs: (.+)/u;
const userKey = /Index key: user/u;
const routineKey = /Index key: routine/u;

const unreviewedMigration =
  /touches the Workouts table after the covered migration/u;

// The reviewed migrations, by scenario: each one is edited in turn.
/** @type {Record<string, string>} */
const editedMigrations = {
  "edited-policies": "20261124120000_personal_records_write_policies.sql",
  "edited-previous-sets-index":
    "20261127120000_workout_sessions_user_started_at_index.sql",
  "edited-progress": "20261101100000_workout_session_progress.sql",
  "edited-records": "20261031130000_personal_records.sql",
  "edited-routines-contract": "20261203120000_routines_contract.sql",
  "edited-routines-expand": "20261202120000_routines_expand.sql",
  "edited-workouts-contract": "20261226210000_workouts_contract.sql",
  "edited-workouts-expand": "20261224150000_workouts_expand.sql",
  "edited-workouts-swap": "20261224200000_workouts_swap.sql",
};

// New migrations, each naming the table or its index as it was called on that
// date: workout_sessions until the Workout rename (ADR 0036), workouts since.
/** @type {Record<string, { file: string, sql: string }>} */
const newMigrations = {
  "new-index-drop": {
    file: "20270101120000_drop_open_workout_index.sql",
    sql: "DROP INDEX public.workouts_one_open_per_user_idx;\n",
  },
  "new-index-drop-before-the-rename": {
    file: "20261101120000_drop_session_index.sql",
    sql: "DROP INDEX public.workout_sessions_one_open_per_user_idx;\n",
  },
  // Dated before the rename but written after it, so it runs out of order.
  "new-index-drop-out-of-order": {
    file: "20261101120000_drop_open_workout_index.sql",
    sql: "DROP INDEX public.workouts_one_open_per_user_idx;\n",
  },
  "new-table-write": {
    file: "20270101120000_reopen_workouts.sql",
    sql: "UPDATE public.workouts SET finished_at = NULL;\n",
  },
};

for (const scenario of [
  "reviewed",
  ...Object.keys(editedMigrations),
  ...Object.keys(newMigrations),
]) {
  void test(`migration guard: ${scenario}`, () => {
    const scratch = mkdtempSync(path.join(tmpdir(), "fitme-migration-guard-"));
    let out;

    try {
      const target = path.join(scratch, migrations);
      cpSync(path.join(root, migrations), target, { recursive: true });

      const edited = editedMigrations[scenario];

      if (edited !== undefined) {
        const file = path.join(target, edited);

        writeFileSync(file, `${readFileSync(file, "utf-8")}\nSELECT 1;\n`);
      }

      const added = newMigrations[scenario];

      if (added !== undefined) {
        writeFileSync(path.join(target, added.file), added.sql);
      }

      const result = spawnSync(
        process.execPath,
        [
          path.join(scripts, "verify.mjs"),
          "--prepare-only",
          "--source-root",
          scratch,
        ],
        { encoding: "utf-8", timeout: 10_000 }
      );

      assert.ifError(result.error);
      out = outputDirectory.exec(result.stdout)?.[1];

      if (scenario === "reviewed") {
        assert.equal(result.status, 0, result.stderr);
        assert.match(result.stdout, userKey);
      } else {
        assert.equal(result.status, 1, result.stdout);
        assert.match(result.stderr, unreviewedMigration);
        // Refused for this file, not for another one before it.
        const refused = edited ?? added?.file;
        assert.ok(refused !== undefined && result.stderr.includes(refused));
      }
    } finally {
      rmSync(scratch, { force: true, recursive: true });

      if (out !== undefined && out !== "") {
        rmSync(out, { force: true, recursive: true });
      }
    }
  });
}

// The covered migration predates both renames: it calls the table
// workout_sessions, and a Routine-keyed declaration names workout_id there;
// routine_id is that column's name since.
for (const column of ["workout_id", "routine_id"]) {
  void test(`index keyed by ${column} is the Routine key`, () => {
    const scratch = mkdtempSync(path.join(tmpdir(), "fitme-routine-key-"));
    let out;

    try {
      const target = path.join(scratch, migrations);
      cpSync(path.join(root, migrations), target, { recursive: true });

      const file = path.join(
        target,
        "20261029120000_one_open_session_per_user.sql"
      );

      const original = readFileSync(file, "utf-8");

      const keyed = original.replace(
        "ON public.workout_sessions (user_id)",
        `ON public.workout_sessions (${column})`
      );

      assert.notEqual(keyed, original);
      writeFileSync(file, keyed);

      const result = spawnSync(
        process.execPath,
        [
          path.join(scripts, "verify.mjs"),
          "--prepare-only",
          "--source-root",
          scratch,
        ],
        { encoding: "utf-8", timeout: 10_000 }
      );

      assert.ifError(result.error);
      out = outputDirectory.exec(result.stdout)?.[1];
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, routineKey);
    } finally {
      rmSync(scratch, { force: true, recursive: true });

      if (out !== undefined && out !== "") {
        rmSync(out, { force: true, recursive: true });
      }
    }
  });
}
