import { describe, expect, it } from "@jest/globals";

import type { CaptureReport } from "~/capture/contract";
import { CAPTURE_PATHS } from "~/capture/contract";
import {
  launchProblems,
  ledgerProblems,
  localeProblems,
  mediaProblems,
  videoProblems,
} from "~/capture/driver/ledger";
import type {
  CaptureLedger,
  LedgerEntry,
} from "~/capture/server/fixture-server";

const ledger = (
  reports: (CaptureReport & { launch: number })[],
  requests: LedgerEntry[] = []
): CaptureLedger => ({ launch: 1, reports, requests });

const LOCALE = {
  appLanguage: "zh-Hant",
  kind: "locale",
  languageTag: "zh-Hant-TW",
  launch: 1,
  regionCode: "TW",
  uses24hourClock: false,
} as const;

const EXPECTED = { appLanguage: "zh-Hant", folder: "zh-Hant-TW", region: "TW" };

describe("the launch itself", () => {
  const startup = (launch: number): LedgerEntry => ({
    expected: true,
    launch,
    method: "GET",
    path: CAPTURE_PATHS.startup,
    status: 200,
  });

  it("passes a launch whose app asked for its Scene", () => {
    expect(launchProblems(ledger([], [startup(1)]), 1)).toEqual([]);
  });

  it("takes a launch the app never asked for its Scene in as one iOS never made", () => {
    expect(launchProblems(ledger([], [startup(2)]), 1)).toEqual([
      {
        message: "iOS never launched the app: it never asked for its Scene",
        reason: "device-unavailable",
      },
    ]);
  });
});

describe("the launch's language", () => {
  it("passes the App language, device language and region the capture asks for", () => {
    expect(localeProblems(ledger([LOCALE]), 1, EXPECTED)).toEqual([]);
  });

  it("fails another language, script or region as the wrong language", () => {
    const problems = localeProblems(
      ledger([
        {
          ...LOCALE,
          appLanguage: "zh-Hans",
          languageTag: "zh-Hans-TW",
          regionCode: "CN",
        },
      ]),
      1,
      EXPECTED
    );

    expect(problems.map(({ reason }) => reason)).toEqual([
      "wrong-language",
      "wrong-language",
      "wrong-language",
    ]);
  });

  it("fails a launch that never said, or said it for another launch", () => {
    expect(
      localeProblems(ledger([{ ...LOCALE, launch: 2 }]), 1, EXPECTED)
    ).toEqual([
      {
        message: "the app never reported the language it launched in",
        reason: "app-crashed",
      },
    ]);
  });
});

describe("the launch's requests and reports", () => {
  it("names a missing Library file as missing media, anything else as unexpected", () => {
    const problems = ledgerProblems(
      ledger(
        [
          { kind: "blocked", launch: 1, url: "https://example.com/x" },
          { kind: "failure", launch: 1, message: "No Scene to start (409)" },
        ],
        [
          {
            expected: false,
            launch: 1,
            method: "GET",
            path: "/storage/v1/render/image/public/library/a/b.jpg",
            status: 404,
          },
          {
            expected: false,
            launch: 1,
            method: "GET",
            path: "/v1/not-a-route",
            status: 501,
          },
          {
            expected: false,
            launch: 0,
            method: "GET",
            path: "/v1/before",
            status: 404,
          },
          {
            expected: true,
            launch: 1,
            method: "GET",
            path: "/v1/profile",
            status: 200,
          },
        ]
      ),
      1
    );

    expect(problems.map(({ reason }) => reason)).toEqual([
      "unexpected-request",
      "app-crashed",
      "missing-media",
      "unexpected-request",
    ]);
    // The failure's own text never reaches a problem.
    expect(problems[2]?.detail).toBe("media-http-404");
    expect(problems.map(({ message }) => message).join(" ")).not.toContain(
      "409"
    );
  });

  it("requires each image displayed in this launch, and none failed", () => {
    const reports = ledger([
      { kind: "media", launch: 1, path: "/a.jpg", status: "displayed" },
      { kind: "media", launch: 1, path: "/b.jpg", status: "failed" },
      { kind: "media", launch: 0, path: "/c.jpg", status: "displayed" },
    ]);

    expect(mediaProblems(reports, 1, ["/a.jpg", "/b.jpg", "/c.jpg"])).toEqual([
      { message: "/b.jpg failed to load", reason: "missing-media" },
      { message: "/c.jpg was never displayed", reason: "missing-media" },
    ]);
  });
});

describe("the launch's clip", () => {
  const CLIP = "/storage/v1/object/public/library/example/clip.mp4";
  const EXPECTED_CLIP = { element: "clip", path: CLIP, seconds: 30.5 / 30 };

  const video = (
    status: "failed" | "held",
    seconds: number | null,
    { launch = 1, path = CLIP } = {}
  ) => ({ kind: "video" as const, launch, path, seconds, status });

  it("passes the clip held at its frame in this launch", () => {
    expect(
      videoProblems(ledger([video("held", 30.5 / 30 + 0.01)]), 1, EXPECTED_CLIP)
    ).toEqual([]);
  });

  it("fails a clip never held, or held in another launch, as missing media", () => {
    for (const reports of [[], [video("held", 30.5 / 30, { launch: 2 })]]) {
      expect(videoProblems(ledger(reports), 1, EXPECTED_CLIP)).toEqual([
        {
          detail: "video-unreported",
          message: `${CLIP} was never held`,
          reason: "missing-media",
        },
      ]);
    }
  });

  it("fails a clip that failed or a seek that landed elsewhere as missing media", () => {
    expect(
      videoProblems(ledger([video("failed", null)]), 1, EXPECTED_CLIP)
    ).toEqual([
      {
        detail: "video-load-failed",
        message: `${CLIP} couldn't be held at ${30.5 / 30}s`,
        reason: "missing-media",
      },
    ]);
    expect(videoProblems(ledger([video("held", 2)]), 1, EXPECTED_CLIP)).toEqual(
      [
        {
          detail: "video-wrong-frame",
          message: `${CLIP} was held at 2s, not ${30.5 / 30}s`,
          reason: "missing-media",
        },
      ]
    );
  });

  it("fails another clip on screen as missing media, held or not", () => {
    const other = "/storage/v1/object/public/library/other/clip.mp4";

    expect(
      videoProblems(
        ledger([video("held", 30.5 / 30), video("held", 1, { path: other })]),
        1,
        EXPECTED_CLIP
      )
    ).toEqual([
      {
        detail: "video-wrong-source",
        message: `the screen played ${other}, not ${CLIP}`,
        reason: "missing-media",
      },
    ]);
  });

  it("names a clip off the fixture server as such", () => {
    expect(
      videoProblems(
        ledger([
          {
            kind: "video",
            launch: 1,
            path: null,
            seconds: null,
            status: "failed",
          },
        ]),
        1,
        EXPECTED_CLIP
      )
    ).toEqual([
      {
        detail: "video-wrong-source",
        message: `the screen played a clip off the fixture server, not ${CLIP}`,
        reason: "missing-media",
      },
    ]);
  });
});
