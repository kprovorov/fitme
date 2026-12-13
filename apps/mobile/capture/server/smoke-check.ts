import type { CaptureLedger } from "./fixture-server";

/** What both launches of the smoke run must have asked for and been given. */
const EVERY_LAUNCH = ["GET /v1/client-config", "GET /v1/profile"] as const;

/** What only the first launch did: switch the units and open the Library. */
const FIRST_LAUNCH = ["PATCH /v1/profile", "GET /v1/exercises"] as const;

/** The MMKV keys the Library leaves (`lib/library-cache.ts`). */
const EXERCISE_CACHE_KEY = "exercises.";

const answered = (ledger: CaptureLedger, launch: number, route: string) =>
  ledger.requests.some(
    ({ expected, launch: at, method, path, status }) =>
      at === launch && expected && status < 400 && `${method} ${path}` === route
  );

/**
 * What's wrong with a smoke run (`capture/smoke.sh`), from the fixture
 * server's ledger after its two launches of the smoke Scene: empty when the
 * capture build reached only fixtures, read the minimum version both times,
 * and started its second launch clean of what the first one left.
 */
export const smokeProblems = (ledger: CaptureLedger): string[] => {
  const problems: string[] = [];

  if (ledger.launch !== 2) {
    problems.push(`expected two launches, the server saw ${ledger.launch}`);
  }

  for (const { launch, method, path, status } of ledger.requests.filter(
    ({ expected }) => !expected
  )) {
    problems.push(
      `launch ${launch}: no fixture answers ${method} ${path} (${status})`
    );
  }

  for (const report of ledger.reports) {
    if (report.kind === "blocked") {
      problems.push(
        `launch ${report.launch}: refused a request to ${report.url}`
      );
    } else if (report.kind === "failure") {
      problems.push(`launch ${report.launch}: ${report.message}`);
    }
  }

  for (const launch of [1, 2]) {
    for (const route of EVERY_LAUNCH) {
      if (!answered(ledger, launch, route)) {
        problems.push(`launch ${launch}: ${route} wasn't answered`);
      }
    }
  }

  for (const route of FIRST_LAUNCH) {
    if (!answered(ledger, 1, route)) {
      problems.push(`launch 1: ${route} wasn't answered`);
    }
  }

  if (answered(ledger, 2, "PATCH /v1/profile")) {
    problems.push("launch 2 changed the Profile, which only launch 1 does");
  }

  const cleared = ledger.reports.find(
    (report) => report.kind === "cleared" && report.launch === 2
  );

  if (!cleared || cleared.kind !== "cleared") {
    problems.push("launch 2 never reported the storage it cleared");
  } else if (
    !cleared.storageKeys.some((key) => key.startsWith(EXERCISE_CACHE_KEY))
  ) {
    problems.push(
      "launch 2 found none of the Exercises launch 1 cached to clear"
    );
  }

  return problems;
};
