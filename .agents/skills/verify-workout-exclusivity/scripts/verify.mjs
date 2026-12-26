/// <reference lib="es2023.array" />

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

import { replay } from "./replay.mjs";

const skill = path.resolve(import.meta.dirname, "..");
const root = path.resolve(skill, "../../..");
const migrationName = "20261029120000_one_open_session_per_user.sql";
const migrationDir = "packages/supabase/supabase/migrations";

// The Workout rename (ADR 0036). The covered migration calls the table
// workout_sessions; the swap step renamed it and its index. Until the expand
// step, workouts was a Plan's table or view, now routines.
const expandName = "20261224150000_workouts_expand.sql";
const swapName = "20261224200000_workouts_swap.sql";

const checksum =
  "936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88";

// Reviewed child tables, policies, and progress-cache triggers only read
// Workouts or follow their changes; they never write the parent or its index.
// The Previous sets index (FIT-851) is a nonunique btree on the table: it
// reserves no key and changes no row. The Routine expand and contract steps
// (ADR 0029) add routine_id beside workout_id, kept equal by a trigger, then
// drop workout_id: a nullable Routine reference, a nonunique index and a
// policy, none of them the user_id key or finished_at. The Workout expand,
// swap and contract steps (ADR 0036) put one-table views over the table, whose
// writes reach the same index, rename the table and its index in place, which
// keeps the index unique on the same key and predicate, then drop the views.
// The cleanup function the swap replaces only finishes or deletes open rows,
// and none of the three calls it. Pin the complete file so an edit to any
// of these migrations requires review again.
const reviewedMigrations = new Map([
  [
    "20261031130000_personal_records.sql",
    "bd431d7748c13666b728072e463a35b5c063329902a7a58a58440c736eb39c69",
  ],
  [
    "20261101100000_workout_session_progress.sql",
    "7b1a09093747e2e7ac00da82a4acaa40fefcf15dcf35ffc21cbc13ca45ae8653",
  ],
  [
    "20261124120000_personal_records_write_policies.sql",
    "d4387eac788bdb8268473caebfa286af3595b1960e525ae7264dc2e1c40d67aa",
  ],
  [
    "20261127120000_workout_sessions_user_started_at_index.sql",
    "cc9cb64bb5c8f0552974e74dbe4ebb3470c5e05605e924dabc30e7d2de31f31d",
  ],
  [
    "20261202120000_routines_expand.sql",
    "f53ea5055b325ec41c81c5d310da65f4fc2bd07efef5bcec6949e641cf67218d",
  ],
  [
    "20261203120000_routines_contract.sql",
    "47c41dd22e42da4c35daec99c42cc63a75e586c72049b428b2a752bc886d9c43",
  ],
  [
    expandName,
    "cc2b01b92240d8c902c94803c0860834ec7a517a38c0f684b6bba07569a0f81b",
  ],
  [
    swapName,
    "704fd6340b275b57f5756c244b39ba9d15e88412703fd30d26da2fa29985ebc6",
  ],
  [
    "20261226210000_workouts_contract.sql",
    "dbf14790129c14ca8ae3a173616e4ce694685a0fc28e61db8208c137d14a6528",
  ],
]);

const { values } = parseArgs({
  options: {
    "prepare-only": { default: false, type: "boolean" },
    "source-root": { default: root, type: "string" },
  },
});

const sourceRoot = path.resolve(values["source-root"]);

/** @param {string} name Migration file name. */
const readMigration = (name) =>
  readFileSync(path.join(sourceRoot, migrationDir, name), "utf-8");

/** @param {string} sql SQL whose comments go. */
const withoutComments = (sql) =>
  sql.replaceAll(/--[^\n]*/gu, "").replaceAll(/\/\*[\s\S]*?\*\//gu, "");

const uncommented = withoutComments(readMigration(migrationName));

// The covered migration predates the Routine rename (ADR 0029): its name for
// a Workout's Routine reference is workout_id, which the contract step
// replaced with routine_id. Either column is the Routine key.
const declaration =
  /CREATE\s+(?<unique>UNIQUE\s+)?INDEX\s+workout_sessions_one_open_per_user_idx\s+ON\s+public\.workout_sessions\s*\(\s*(?<key>user_id|workout_id|routine_id)\s*\)\s+WHERE\s+finished_at\s+IS\s+NULL\s*;/iu.exec(
    uncommented
  );

if (!declaration) {
  throw new Error(
    "Unsupported index declaration: recheck and update the model; refusing to guess."
  );
}

const tail = uncommented.slice(declaration.index + declaration[0].length);

if (!/^\s*END\s*\$\$\s*;\s*$/iu.test(tail)) {
  throw new Error(
    "Unexpected SQL after the covered index declaration; recheck the migration before trusting this model."
  );
}

const coveredNames =
  /\bworkout_sessions\b|(?:workout_sessions|workouts)_one_open_per_user_idx/iu;

const newTableName = /\bworkouts\b/iu;

// A later migration that mentions this table requires review before this
// historical declaration can be treated as the current database contract. The
// table's old name and both names of its index are looked for in all of them,
// its new name only from the expand step on.
for (const name of readdirSync(
  path.join(sourceRoot, migrationDir)
).toSorted()) {
  if (name > migrationName && name.endsWith(".sql")) {
    const migration = readMigration(name);
    const sql = withoutComments(migration);

    if (
      coveredNames.test(sql) ||
      (name >= expandName && newTableName.test(sql))
    ) {
      if (
        reviewedMigrations.get(name) ===
        createHash("sha256").update(migration).digest("hex")
      ) {
        continue;
      }

      throw new Error(
        `${name} touches the Workouts table after the covered migration. Review its effect and update this guard.`
      );
    }
  }
}

// The replay runs the real renames, so its writes go to the table and index
// under the names they have now.
const swap = withoutComments(readMigration(swapName));

const renameSql = [
  /ALTER\s+TABLE\s+public\.workout_sessions\s+RENAME\s+TO\s+workouts\s*;/iu,
  /ALTER\s+INDEX\s+public\.workout_sessions_one_open_per_user_idx\s+RENAME\s+TO\s+workouts_one_open_per_user_idx\s*;/iu,
].map((pattern) => {
  const statement = pattern.exec(swap)?.[0];

  if (statement === undefined) {
    throw new Error(
      `${swapName} no longer renames the covered table or index as expected; recheck it before trusting this model.`
    );
  }

  return statement;
});

const key = declaration.groups.key.toLowerCase();
let keyMode = "none";

if (declaration.groups.unique) {
  keyMode = key === "user_id" ? "user" : "routine";
}

const out = mkdtempSync(path.join(tmpdir(), "fitme-workout-proof-"));

writeFileSync(
  path.join(out, "Workouts.tla"),
  readFileSync(path.join(skill, "Workouts.tla"))
);

writeFileSync(
  path.join(out, "view.mjs"),
  readFileSync(path.join(skill, "view.mjs"))
);

for (const [name, twoUsers] of [
  ["same-user", false],
  ["two-users", true],
]) {
  writeFileSync(
    path.join(out, `${name}.cfg`),
    `INIT Init\nNEXT Next\nCONSTANTS\n  KeyMode = "${keyMode}"\n  TwoUsers = ${String(twoUsers).toUpperCase()}\nINVARIANT OneOpenPerUser\n`
  );
}

writeFileSync(
  path.join(out, "source.json"),
  JSON.stringify(
    { index: declaration[0], keyMode, renames: renameSql, sourceRoot },
    null,
    2
  )
);

console.log(`Index key: ${keyMode}; generated model/configs: ${out}`);

if (values["prepare-only"]) {
  process.exit(0);
}

const jar =
  process.env.TLA2TOOLS ?? path.join(tmpdir(), "fitme-tla2tools-1.7.4.jar");

if (!existsSync(jar)) {
  execFileSync(
    "curl",
    [
      "--fail",
      "--location",
      "--silent",
      "--show-error",
      "--max-time",
      "60",
      "https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar",
      "--output",
      jar,
    ],
    { stdio: "inherit" }
  );
}

if (createHash("sha256").update(readFileSync(jar)).digest("hex") !== checksum) {
  throw new Error(
    `TLC checksum mismatch at ${jar}; expected the pinned 1.7.4 artifact.`
  );
}

let failed = false;

for (const name of ["same-user", "two-users"]) {
  const result = spawnSync(
    process.env.JAVA ?? "java",
    [
      "-XX:+UseParallelGC",
      "-Xmx512m",
      "-cp",
      jar,
      "tlc2.TLC",
      "-workers",
      "1",
      "-config",
      `${name}.cfg`,
      "-metadir",
      `${name}-states`,
      "Workouts.tla",
    ],
    { cwd: out, encoding: "utf-8", maxBuffer: 8 * 1024 * 1024, timeout: 60_000 }
  );

  const log = (result.stdout ?? "") + (result.stderr ?? "");
  writeFileSync(path.join(out, `${name}.out`), log);

  if (result.error) {
    throw result.error;
  }

  const violation = log.includes("Invariant OneOpenPerUser is violated");

  if (result.status !== 0 && !violation) {
    throw new Error(`TLC could not check ${name}; see ${out}/${name}.out`);
  }

  if (!(
    violation ||
    log.includes("Model checking completed. No error has been found.")
  )) {
    throw new Error(`Incomplete TLC result; see ${out}/${name}.out`);
  }

  console.log(
    `${name}: ${violation ? "FAIL OneOpenPerUser" : "PASS"}; ${/\d+ states generated, [^\n]*/u.exec(log)?.[0] ?? "see log"}`
  );
  failed ||= violation;
}

// Replay the same property with the actual index SQL in isolated Postgres.
// A failure must be witnessed in SQL as well as in the model.
const sqlFailure = replay({
  indexSql: declaration[0],
  out,
  renameSql,
  routineColumn: key === "user_id" ? undefined : key,
});

if (sqlFailure !== failed) {
  throw new Error(
    `Model/SQL disagreement: model violation=${failed}, SQL violation=${sqlFailure}. Fix the model or replay before trusting this result.`
  );
}

console.log(
  `${failed ? "FAIL" : "PASS"}: model and SQL agree. Evidence: ${out}`
);

process.exitCode = failed ? 1 : 0;
