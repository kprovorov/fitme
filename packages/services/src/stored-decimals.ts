import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

/**
 * Heights and weights are stored with more decimals than anyone reads, so
 * switching the measurement system and back gives a User the values they had:
 * 130 lbs is stored as 58.967078 kg, which comes back as 130, where 58.97
 * would come back as 130.01 (FIT-1442). Whatever answers one rounds it to 2
 * decimals through this module, in SQL or in JavaScript, so a weight reads the
 * same everywhere. What copies one from row to row copies it as stored, except
 * a whole-Plan save (a Plan Proposal's too), which writes the 2 decimals it was
 * given.
 */

/** The decimals of every height and weight column, which a conversion keeps. */
export const STORED_DECIMALS = 6;

/** The decimals every answer has. */
const READ_DECIMALS = 2;

const STORED_SCALE = 10 ** STORED_DECIMALS;
const READ_SCALE = 10 ** READ_DECIMALS;

/** `value` rounded to `decimals` in SQL, halves up. */
export const roundedTo = (value: SQLWrapper, decimals: number): SQL<string> =>
  sql<string>`round(${value}, ${sql.raw(String(decimals))})`;

/** A stored height or weight as it's read, in SQL: 2 decimals, halves up. */
export const roundedForRead = (column: AnyPgColumn): SQL<string> =>
  roundedTo(column, READ_DECIMALS);

/**
 * A stored height or weight (a numeric column arrives as a string) as it's
 * read: a number with 2 decimals, halves up, as `roundedForRead` rounds in
 * Postgres. Counting in whole millionths keeps that exact: as a double, 1.005
 * is a hair under itself and `1.005 * 100` would round down.
 */
export const readStored = (value: string): number =>
  Math.round(
    Math.round(Number(value) * STORED_SCALE) / (STORED_SCALE / READ_SCALE)
  ) / READ_SCALE;

/** `readStored`, `null` kept. */
export const readStoredOrNull = (value: string | null): number | null =>
  value === null ? null : readStored(value);
