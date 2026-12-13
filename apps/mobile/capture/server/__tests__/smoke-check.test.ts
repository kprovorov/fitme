import { describe, expect, it } from "@jest/globals";

import type {
  CaptureLedger,
  LedgerEntry,
} from "~/capture/server/fixture-server";
import { smokeProblems } from "~/capture/server/smoke-check";

const answered = (launch: number, route: string): LedgerEntry => {
  const [method = "GET", path = "/"] = route.split(" ");

  return { expected: true, launch, method, path, status: 200 };
};

/** Two launches as a clean smoke run makes them. */
const cleanRun = (): CaptureLedger => ({
  launch: 2,
  reports: [
    { documents: [], kind: "cleared", launch: 1, storageKeys: [] },
    {
      documents: [],
      kind: "cleared",
      launch: 2,
      storageKeys: ["exercises.en.summary.example-press"],
    },
  ],
  requests: [
    answered(1, "GET /v1/client-config"),
    answered(1, "GET /v1/profile"),
    answered(1, "PATCH /v1/profile"),
    answered(1, "GET /v1/exercises"),
    answered(2, "GET /v1/client-config"),
    answered(2, "GET /v1/profile"),
  ],
});

describe("the smoke run's checks", () => {
  it("pass a run that reached only fixtures and started clean", () => {
    expect(smokeProblems(cleanRun())).toEqual([]);
  });

  it("fail a request no fixture answered", () => {
    const run = cleanRun();

    const ledger = {
      ...run,
      requests: [
        ...run.requests,
        {
          expected: false,
          launch: 2,
          method: "GET",
          path: "/arnold/eve/v1/session",
          status: 404,
        },
      ],
    };

    expect(smokeProblems(ledger)).toEqual([
      "launch 2: no fixture answers GET /arnold/eve/v1/session (404)",
    ]);
  });

  it("fail a request refused off the machine and a failed startup", () => {
    const run = cleanRun();

    const ledger: CaptureLedger = {
      ...run,
      reports: [
        ...run.reports,
        { kind: "blocked", launch: 1, url: "https://example.com/x" },
        { kind: "failure", launch: 2, message: "No Scene to start (409)" },
      ],
    };

    expect(smokeProblems(ledger)).toEqual([
      "launch 1: refused a request to https://example.com/x",
      "launch 2: No Scene to start (409)",
    ]);
  });

  it("fail a launch that never read the minimum version", () => {
    const run = cleanRun();

    const ledger = {
      ...run,
      requests: run.requests.filter(
        ({ launch, path }) => !(launch === 2 && path === "/v1/client-config")
      ),
    };

    expect(smokeProblems(ledger)).toEqual([
      "launch 2: GET /v1/client-config wasn't answered",
    ]);
  });

  it("fail a second launch that found nothing of the first to clear", () => {
    const run = cleanRun();

    const ledger = {
      ...run,
      reports: run.reports.map((report) =>
        report.kind === "cleared" ? { ...report, storageKeys: [] } : report
      ),
    };

    expect(smokeProblems(ledger)).toEqual([
      "launch 2 found none of the Exercises launch 1 cached to clear",
    ]);
  });

  it("fail a run with the wrong number of launches", () => {
    expect(smokeProblems({ ...cleanRun(), launch: 3 })).toEqual([
      "expected two launches, the server saw 3",
    ]);
  });
});
