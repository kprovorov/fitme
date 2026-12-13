/// <reference types="node" />

// Small file helpers the marketing screenshot scripts share.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * @param {Uint8Array} bytes Bytes.
 * @returns {string} Their sha256, hex.
 */
export const sha256 = (bytes) =>
  crypto.createHash("sha256").update(bytes).digest("hex");

/**
 * @param {unknown} value Parsed JSON value.
 * @returns {string | undefined} The text, when it's text.
 */
export const textOf = (value) =>
  String(value) === value ? String(value) : undefined;

/**
 * @param {unknown} value Parsed JSON.
 * @returns {value is Record<string, unknown>} Whether it's a plain object.
 */
export const isObject = (value) =>
  value instanceof Object && !Array.isArray(value);

/**
 * Writes a file whole or not at all, so a failed run never leaves half of one.
 * @param {string} file Where.
 * @param {Uint8Array} bytes What.
 */
export const writeAtomically = (file, bytes) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;

  try {
    fs.writeFileSync(temporary, bytes);
    fs.renameSync(temporary, file);
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
};
