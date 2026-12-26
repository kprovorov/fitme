/// <reference types="node" />

import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

// No connection string or project environment is used. This starts a fresh
// local cluster, listening only on its private Unix socket, and stops it.
/**
 * @param {object} options What to replay, and where.
 * @param {string} options.indexSql The covered migration's index declaration,
 *   on the table's name there, `workout_sessions`.
 * @param {string} options.out Directory for the isolated cluster and evidence.
 * @param {string[]} options.renameSql The swap migration's renames of that
 *   table and index, run after the declaration.
 * @param {string} [options.routineColumn] Name of the Workout's Routine
 *   reference: the column a Routine-keyed declaration names (`workout_id` in
 *   the covered migration, which predates the Routine rename), `routine_id`
 *   otherwise.
 */
export const replay = ({
  indexSql,
  out,
  renameSql,
  routineColumn = "routine_id",
}) => {
  if (!/^(?:routine_id|workout_id)$/u.test(routineColumn)) {
    throw new Error(`Unsupported Routine column: ${routineColumn}`);
  }

  const bin = process.env.PG_BIN;

  /** @param {string} name PostgreSQL executable name. */
  const command = (name) =>
    bin !== undefined && bin !== "" ? path.join(bin, name) : name;

  // libpq can prefer PGHOSTADDR over an explicit -h socket, and PGSERVICE
  // can load connection settings. No inherited PG* settings reach a child.
  // LC_ALL=C matches initdb's --no-locale: on macOS a postmaster started with
  // no locale in its environment aborts ("postmaster became multithreaded
  // during startup"), and an inherited one has no say in the replay.
  const postgresEnv = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([name]) => !name.startsWith("PG"))
    ),
    LC_ALL: "C",
  };

  const data = path.join(out, "postgres");
  const socket = path.join(out, "socket");
  mkdirSync(socket, { mode: 0o700 });

  /**
   * @param {string} name PostgreSQL executable name.
   * @param {string[]} args Command arguments.
   */
  const run = (name, args, options = {}) =>
    execFileSync(command(name), args, {
      encoding: "utf-8",
      timeout: 15_000,
      stdio: "pipe",
      env: postgresEnv,
      ...options,
    });

  run("initdb", [
    "-D",
    data,
    "-A",
    "trust",
    "-U",
    "fitme_formal",
    "--no-locale",
    "--encoding=UTF8",
  ]);
  const options = `-h '' -k '${socket}' -c fsync=off`;
  run("pg_ctl", [
    "-D",
    data,
    "-l",
    path.join(out, "postgres.log"),
    "-o",
    options,
    "-w",
    "start",
  ]);

  const args = [
    "-X",
    "-h",
    socket,
    "-U",
    "fitme_formal",
    "-d",
    "postgres",
    "-v",
    "ON_ERROR_STOP=1",
    "-At",
  ];

  /** @param {string} text SQL statement to execute. */
  const sql = (text) => run("psql", [...args, "-c", text]);
  let violation = false;
  const evidence = [];

  try {
    sql(
      `CREATE TABLE public.workout_sessions (id integer PRIMARY KEY, user_id text NOT NULL, ${routineColumn} text, finished_at timestamptz); ${indexSql}`
    );

    for (const rename of renameSql) {
      sql(rename);
    }

    // The index as the renames left it, then both preflight reads, which see
    // empty; two raw writers then commit Workouts of different Routines. This
    // is a path allowed by the model's direct-insert actions.
    evidence.push(
      sql(
        "SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND indexname='workouts_one_open_per_user_idx';"
      ).trim(),
      `Preflight A: ${sql("SELECT count(*) FROM workouts;").trim()}`,
      `Preflight B: ${sql("SELECT count(*) FROM workouts;").trim()}`
    );
    sql("INSERT INTO workouts VALUES (1, 'user1', 'routineA', NULL);");

    const second = (() => {
      try {
        sql("INSERT INTO workouts VALUES (2, 'user1', 'routineB', NULL);");

        return "committed";
      } catch (error) {
        if (
          !String(error.stderr).includes(
            "duplicate key value violates unique constraint"
          )
        ) {
          throw error;
        }

        return "rejected by unique index";
      }
    })();

    const count = Number(
      sql(
        "SELECT count(*) FROM workouts WHERE user_id='user1' AND finished_at IS NULL;"
      ).trim()
    );

    violation ||= count > 1;
    evidence.push(`A commits; B ${second}; open for user1: ${count}`);
    // Replay TLC's shortest counterexample: an orphan is already open;
    // a writer inserts a Workout from Routine A and commits it.
    sql(
      "TRUNCATE workouts; INSERT INTO workouts VALUES (0, 'user1', NULL, NULL);"
    );

    try {
      sql("INSERT INTO workouts VALUES (3, 'user1', 'routineA', NULL);");
    } catch (error) {
      if (
        !String(error.stderr).includes(
          "duplicate key value violates unique constraint"
        )
      ) {
        throw error;
      }
    }

    const orphanCount = Number(
      sql("SELECT count(*) FROM workouts WHERE finished_at IS NULL;").trim()
    );

    violation ||= orphanCount > 1;
    evidence.push(
      `Orphan already open, another Routine starts; committed open rows: ${orphanCount}`
    );
    sql("TRUNCATE workouts;");
    sql(
      "BEGIN; INSERT INTO workouts VALUES (1, 'user1', 'routineA', NULL); ROLLBACK; INSERT INTO workouts VALUES (2, 'user1', 'routineB', NULL);"
    );
    evidence.push(
      `Rollback releases key: ${sql("SELECT count(*) FROM workouts;").trim()} row`
    );
    sql(
      "UPDATE workouts SET finished_at=now(); INSERT INTO workouts VALUES (3, 'user1', 'routineA', NULL);"
    );
    evidence.push(
      `Finish releases key: ${sql("SELECT count(*) FROM workouts WHERE finished_at IS NULL;").trim()} open row`
    );
    sql("INSERT INTO workouts VALUES (4, 'user2', 'routineC', NULL);");
    evidence.push(
      `Another User starts: ${sql("SELECT count(*) FROM workouts WHERE finished_at IS NULL;").trim()} total open rows`
    );
  } finally {
    run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]);
    rmSync(data, { recursive: true, force: true });
    writeFileSync(path.join(out, "sql-replay.txt"), `${evidence.join("\n")}\n`);
  }

  console.log(`SQL replay: ${violation ? "FAIL OneOpenPerUser" : "PASS"}`);

  return violation;
};
