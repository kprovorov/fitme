/**
 * What the fixture server's ledger says about one launch of a Scene: the
 * language the app launched in, what it couldn't do, every request no
 * fixture answered and every image it drew.
 */
import { CAPTURE_PATHS } from "../contract";
import type { CaptureLedger } from "../server/fixture-server";
import type { AttemptProblem } from "./reasons";

/** The Library's media on the fixture server: a miss is missing media. */
const LIBRARY_MEDIA = "/storage/v1/";

/** What the capture expects the app to have launched in. */
export interface ExpectedLocale {
  readonly appLanguage: string;
  /** The device's language with its region, as the folder names it. */
  readonly folder: string;
  readonly region: string;
}

/**
 * Whether iOS launched the app at all: its first act is asking for its
 * Scene. One that never asked never ran, which is the device's failure (a
 * simulator still settling after its restart), not a crash of the app's.
 */
export const launchProblems = (
  ledger: CaptureLedger,
  launch: number
): AttemptProblem[] =>
  ledger.requests.some(
    (request) =>
      request.launch === launch &&
      request.method === "GET" &&
      request.path === CAPTURE_PATHS.startup
  )
    ? []
    : [
        {
          message: "iOS never launched the app: it never asked for its Scene",
          reason: "device-unavailable",
        },
      ];

/**
 * The launch's language and region against the capture's: the App language
 * the app's text is in, the device's preferred language and its region. A
 * launch that never said is one that never started its Scene.
 */
export const localeProblems = (
  ledger: CaptureLedger,
  launch: number,
  expected: ExpectedLocale
): AttemptProblem[] => {
  const locale = ledger.reports.find(
    (report) => report.kind === "locale" && report.launch === launch
  );

  if (locale?.kind !== "locale") {
    return [
      {
        message: "the app never reported the language it launched in",
        reason: "app-crashed",
      },
    ];
  }

  const problems: AttemptProblem[] = [];

  if (locale.appLanguage !== expected.appLanguage) {
    problems.push({
      message: `the app's text is in ${locale.appLanguage}, not ${expected.appLanguage}`,
      reason: "wrong-language",
    });
  }

  if (locale.languageTag !== expected.folder) {
    problems.push({
      message: `iOS launched the app in ${locale.languageTag}, not ${expected.folder}`,
      reason: "wrong-language",
    });
  }

  if (locale.regionCode !== expected.region) {
    problems.push({
      message: `iOS launched the app in the region ${locale.regionCode ?? "none"}, not ${expected.region}`,
      reason: "wrong-language",
    });
  }

  return problems;
};

/**
 * Everything the launch did that a capture can't have: a startup that
 * failed, a request refused off the machine, a request no fixture answered
 * (a Library file the snapshot hasn't got being missing media).
 */
export const ledgerProblems = (
  ledger: CaptureLedger,
  launch: number
): AttemptProblem[] => {
  const problems: AttemptProblem[] = [];

  for (const report of ledger.reports) {
    if (report.launch !== launch) {
      continue;
    }

    if (report.kind === "failure") {
      problems.push({
        message: "the Scene didn't start in the app",
        reason: "app-crashed",
      });
    } else if (report.kind === "blocked") {
      problems.push({
        message: "the app tried to reach a server off this machine",
        reason: "unexpected-request",
      });
    }
  }

  for (const {
    expected,
    launch: at,
    method,
    path,
    status,
  } of ledger.requests) {
    if (at === launch && !expected) {
      problems.push(
        path.startsWith(LIBRARY_MEDIA)
          ? {
              message: `no Library file for ${method} ${path} (${status})`,
              reason: "missing-media",
            }
          : {
              message: `no fixture answers ${method} ${path} (${status})`,
              reason: "unexpected-request",
            }
      );
    }
  }

  return problems;
};

/**
 * The images a capture needs on screen, against what the app drew: each one
 * displayed in this launch, and none failed.
 */
export const mediaProblems = (
  ledger: CaptureLedger,
  launch: number,
  paths: readonly string[]
): AttemptProblem[] => {
  const displayed = new Set<string>();
  const failed = new Set<string>();

  for (const report of ledger.reports) {
    if (report.kind === "media" && report.launch === launch) {
      (report.status === "displayed" ? displayed : failed).add(report.path);
    }
  }

  return paths.flatMap((path): AttemptProblem[] => {
    if (failed.has(path)) {
      return [{ message: `${path} failed to load`, reason: "missing-media" }];
    }

    return displayed.has(path)
      ? []
      : [{ message: `${path} was never displayed`, reason: "missing-media" }];
  });
};
