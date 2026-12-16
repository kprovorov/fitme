import { attachDatabasePool } from "@vercel/functions";
import { drizzle } from "drizzle-orm/node-postgres";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import * as relations from "./relations";
import * as tables from "./schema";

/**
 * The raw pool and Drizzle client. Internal to packages/db: apps only ever get
 * a transaction through asUser or withService (ADR 0003), so nothing outside
 * this package may import this module.
 */

/** The fitme login's pooler connection string, with `application_name`. */
const DATABASE_URL_ENV = "FITME_DATABASE_URL";

// Fluid instances each hold their own pool; keep it small (research §9.5).
const POOL_MAX = 5;

// attachDatabasePool recognizes pg by this option and keeps the function
// alive until idle clients are released.
const IDLE_TIMEOUT_MS = 10_000;

interface Connection {
  applicationName: string;
  db: Database;
  pool: Pool;
}

/** The generated tables and their relations, for typed and relational queries. */
const schema = { ...tables, ...relations };

export type Database = NodePgDatabase<typeof schema>;

let connection: Connection | undefined;

const readConfig = () => {
  const connectionString = process.env[DATABASE_URL_ENV];

  if (connectionString === undefined || connectionString === "") {
    throw new Error(`${DATABASE_URL_ENV} is not set`);
  }

  if (!URL.canParse(connectionString)) {
    throw new Error(`${DATABASE_URL_ENV} is not a URL`);
  }

  const applicationName = new URL(connectionString).searchParams.get(
    "application_name"
  );

  if (applicationName === null || applicationName === "") {
    throw new Error(
      `${DATABASE_URL_ENV} must set application_name so database activity stays attributable`
    );
  }

  return { applicationName, connectionString };
};

/** The pool, created from env on first use. */
export const getConnection = (): Connection => {
  if (connection) {
    return connection;
  }

  const { applicationName, connectionString } = readConfig();

  const pool = new Pool({
    application_name: applicationName,
    connectionString,
    idleTimeoutMillis: IDLE_TIMEOUT_MS,
    max: POOL_MAX,
  });

  // An idle client that errors (the pooler or Postgres dropped it) is removed
  // from the pool; without a listener the error would crash the process.
  pool.on("error", () => {
    // The pool already removes the failed idle client; no further action is needed.
  });
  // A no-op off Vercel.
  attachDatabasePool(pool);
  connection = { applicationName, db: drizzle({ client: pool, schema }), pool };

  return connection;
};

/** Closes the pool. For tests and scripts that must exit. */
export const closeConnection = async () => {
  const current = connection;
  connection = undefined;
  await current?.pool.end();
};
