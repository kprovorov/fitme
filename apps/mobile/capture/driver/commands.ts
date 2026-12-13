/**
 * The programs an attempt runs (`xcrun simctl`, `maestro`), behind one seam,
 * so a test answers them instead of a Mac. Never through a shell.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";

import { z } from "zod";

export interface CommandResult {
  readonly status: number | null;
  readonly stderr: string;
  readonly stdout: string;
}

export interface RunOptions {
  /** Added to the environment the program gets. */
  readonly env?: Readonly<Record<string, string>>;
  /** Kills it after this long, answering a `null` status. */
  readonly timeoutMs?: number;
}

export type RunCommand = (
  file: string,
  args: readonly string[],
  options?: RunOptions
) => Promise<CommandResult>;

/** Runs a program to its end, collecting what it printed. */
export const runCommand: RunCommand = async (file, args, options = {}) => {
  const child = spawn(file, args, {
    env: { ...process.env, ...options.env },
    stdio: ["ignore", "pipe", "pipe"],
  });

  const stdout: Buffer[] = [];
  const stderr: Buffer[] = [];
  child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
  child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));

  const timer =
    options.timeoutMs === undefined
      ? undefined
      : setTimeout(() => child.kill("SIGKILL"), options.timeoutMs);

  try {
    // `once` rejects on the child's "error": a program that didn't start.
    const closed: unknown[] = await once(child, "close");

    return {
      status: z.number().nullable().parse(closed[0]),
      stderr: Buffer.concat(stderr).toString("utf-8"),
      stdout: Buffer.concat(stdout).toString("utf-8"),
    };
  } finally {
    clearTimeout(timer);
  }
};
