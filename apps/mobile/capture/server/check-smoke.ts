/**
 * Reads the fixture server's ledger after a smoke run and fails on any of
 * `smokeProblems`: `tsx capture/server/check-smoke.ts` (`capture/smoke.sh`).
 */
import { CAPTURE_ORIGIN, CAPTURE_PATHS } from "../contract";
import type { CaptureLedger } from "./fixture-server";
import { smokeProblems } from "./smoke-check";

// A function, not top-level await: the app's TypeScript runs as CommonJS.
const main = async () => {
  const response = await fetch(`${CAPTURE_ORIGIN}${CAPTURE_PATHS.ledger}`);

  if (!response.ok) {
    throw new Error(
      `The fixture server answered its ledger ${response.status}`
    );
  }

  // SAFETY: the ledger is the fixture server's own answer, written by
  // `CaptureState.ledger` from the same types.
  const ledger = (await response.json()) as CaptureLedger;
  const problems = smokeProblems(ledger);

  console.log(
    `capture: ${ledger.requests.length} requests over ${ledger.launch} launches`
  );

  for (const problem of problems) {
    console.error(`capture: ✗ ${problem}`);
  }

  if (problems.length > 0) {
    process.exitCode = 1;
  } else {
    console.log(
      "capture: ✓ only fixtures answered, and launch 2 started clean"
    );
  }
};

void main();
