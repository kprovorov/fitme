import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";

import { CAPTURE_PATHS } from "~/capture/contract";
import { BARE_SIZE, runAttempt } from "~/capture/driver/attempt";
import type {
  AttemptDependencies,
  DecodedImage,
} from "~/capture/driver/attempt";
import type { CommandResult, RunCommand } from "~/capture/driver/commands";
import { reasonOf } from "~/capture/driver/reasons";
import { startFixtureServer } from "~/capture/server/fixture-server";
import type { FixtureServer } from "~/capture/server/fixture-server";
import { captureScenes } from "~/capture/server/scenes";
import { fakeExercise } from "~/test-utils/fake-exercises";

const RUNTIME = "com.apple.CoreSimulator.SimRuntime.iOS-27-2";
const TYPE = "com.apple.CoreSimulator.SimDeviceType.iPhone-18-Pro";
const THUMBNAIL = "/storage/v1/render/image/public/library";

/** Made-up Exercises, enough for the Library's seven required rows. */
const EXERCISES = Array.from({ length: 8 }, (_, index) =>
  fakeExercise(`example-${index}`, {
    name: `Example ${index}`,
    thumbnail: { extension: "jpg", oid: String(index).repeat(64) },
    translations: { uk: { name: `Приклад ${index}` } },
  })
);

const SLUGS = EXERCISES.map(({ slug }) => slug);

/** The Exercise of an Exercise detail Scene, made up but for its slug. */
const CURL = fakeExercise("cable-bar-curl", {
  difficulty: "intermediate",
  equipment: ["cable"],
  movement_patterns: ["pull"],
  name: "Example Curl",
  translations: {
    uk: { name: "Приклад згинання", short_description: "Опис згинання" },
  },
  video: { extension: "mp4", oid: "c".repeat(64) },
});

const CURL_CLIP = `/storage/v1/object/public/library/cable-bar-curl/${"c".repeat(64)}.mp4`;

/** The Exercise detail on screen, in points: the clip, then its text. */
const CURL_SCREEN = [
  { bounds: "[8,100][394,335]", label: "Відео: Приклад згинання" },
  { bounds: "[16,350][300,380]", label: "Приклад згинання" },
  { bounds: "[16,390][150,410]", label: "Обладнання: Блок" },
  { bounds: "[160,390][300,410]", label: "Складність: Середній рівень" },
  { bounds: "[16,415][150,435]", label: "Тип руху: Тяга" },
  { bounds: "[16,450][386,500]", label: "Опис згинання" },
  {
    bounds: "[16,600][200,640]",
    label: "Додати нотатку до вправи Приклад згинання",
  },
];

/** The clip's box on the screenshot, in pixels (3 to a point). */
const inClip = (x: number, y: number) =>
  x >= 24 && x < 1182 && y >= 300 && y < 1005;

const thumbnailOf = (index: number) =>
  `${THUMBNAIL}/example-${index}/${String(index).repeat(64)}.jpg`;

/** How the fake app and screen behave in one test. */
interface Device {
  /** The App language the app reports it launched in. */
  appLanguage: string;
  /** The images it reports displayed, by row. */
  displayed: number[];
  /** Whether iOS launches it at all, and whether it dies once launched. */
  launches: "crashes" | "never" | "yes";
  /** The rows on screen, from the first. */
  rows: number;
  languageTag: string;
  regionCode: string;
  /** What the screen shows instead of the Library's rows, if anything. */
  screen: { bounds: string; label: string }[] | null;
  /** The clips it reports held or failed. */
  videos: { path: string; seconds: number | null; status: string }[];
}

let dir: string;
let server: FixtureServer | null;
let device: Device;
const settings = new Map<string, string>();

const ok = (stdout = ""): CommandResult => ({ status: 0, stderr: "", stdout });

/** The rows the screen shows, 72 points each, below the header. */
const hierarchy = (labels: string[], title: string) =>
  JSON.stringify({
    attributes: { accessibilityText: "", bounds: "[0,0][402,874]" },
    children: [
      {
        attributes: { accessibilityText: title, bounds: "[150,60][250,90]" },
        children: [],
      },
      ...labels.map((label, index) => ({
        attributes: {
          accessibilityText: `${label}, Chest`,
          bounds: `[16,${200 + index * 72}][386,${270 + index * 72}]`,
        },
        children: [],
      })),
      {
        attributes: {
          accessibilityText: "Бібліотека",
          bounds: "[300,800][380,850]",
        },
        children: [],
      },
    ],
  });

/** What the app tells the server once Maestro launches it. */
const launchApp = async () => {
  if (server === null) {
    return;
  }

  // Node's own client: Jest's `fetch` is Expo's, which reaches no socket.
  const report = async (body: unknown) => {
    const sent = http.request(`${server?.origin}${CAPTURE_PATHS.report}`, {
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });

    sent.end(JSON.stringify(body));
    const [response] = await once(sent, "response");
    // SAFETY: `once` answers the event's arguments; "response" has one.
    (response as http.IncomingMessage).resume();
  };

  if (device.launches === "never") {
    return;
  }

  const asked = http.request(`${server.origin}${CAPTURE_PATHS.startup}`);
  asked.end();
  const [answered] = await once(asked, "response");
  // SAFETY: `once` answers the event's arguments; "response" has one.
  (answered as http.IncomingMessage).resume();

  if (device.launches === "crashes") {
    return;
  }

  const { launch } = server.ledger();
  await report({
    appLanguage: device.appLanguage,
    kind: "locale",
    languageTag: device.languageTag,
    launch,
    regionCode: device.regionCode,
    uses24hourClock: true,
  });

  await Promise.all(
    device.displayed.map((index) =>
      report({ kind: "media", path: thumbnailOf(index), status: "displayed" })
    )
  );
  await Promise.all(
    device.videos.map((video) => report({ kind: "video", ...video }))
  );
};

/** The screen Maestro reads: the device's own, or the Library's rows. */
const screenNow = () =>
  device.screen
    ? JSON.stringify({
        attributes: { accessibilityText: "", bounds: "[0,0][402,874]" },
        children: device.screen.map(({ bounds, label }) => ({
          attributes: { accessibilityText: label, bounds },
          children: [],
        })),
      })
    : hierarchy(
        Array.from({ length: device.rows }, (_, index) => `Приклад ${index}`),
        "Бібліотека"
      );

/** `xcrun simctl` and `maestro` on a Mac that has the capture device. */
const run: RunCommand = async (file, args) => {
  const [command, ...rest] = file === "xcrun" ? args.slice(1) : args.slice(2);

  if (file === "maestro" && command === "test") {
    await launchApp();

    return ok();
  }

  if (file === "maestro") {
    return ok(screenNow());
  }

  switch (command) {
    case "list": {
      return ok(
        JSON.stringify({
          devices: {
            [RUNTIME]: [
              {
                deviceTypeIdentifier: TYPE,
                isAvailable: true,
                name: "Fitme Capture",
                state: "Booted",
                udid: "U",
              },
            ],
          },
          devicetypes: [{ identifier: TYPE }],
          runtimes: [{ identifier: RUNTIME, isAvailable: true }],
        })
      );
    }

    case "spawn": {
      if (rest[1] === "launchctl") {
        return ok(
          device.launches === "yes"
            ? "123\t0\tUIKitApplication:com.fitmeproject.ios.capture[1][rb-legacy]\n"
            : ""
        );
      }

      if (rest[2] === "write") {
        settings.set(
          rest[4] ?? "",
          rest[5] === "-array" ? `("${rest[6]}")` : (rest[6] ?? "")
        );
      }

      return ok(settings.get(rest[4] ?? "") ?? "");
    }

    case "ui": {
      return ok(
        rest.length === 2 ? (rest[1] === "appearance" ? "dark" : "large") : ""
      );
    }

    case "status_bar": {
      return ok("Time: 9:41\nWiFi Bars: 3\nCell Bars: 4\nBattery Level: 100\n");
    }

    case "io": {
      const shotFile = String(rest.at(-1));
      writeFileSync(shotFile, path.basename(shotFile));

      return ok();
    }

    default: {
      return ok();
    }
  }
};

/** Every screenshot decodes the same: the screen is still. */
const decodePng = (): DecodedImage => ({
  alpha: false,
  height: BARE_SIZE.height,
  pixels: new Uint8Array([1, 2, 3]),
  width: BARE_SIZE.width,
});

const dependencies = (): AttemptDependencies => ({
  app: dir,
  decodePng,
  dir,
  flowsDir: path.join(dir, "flows"),
  run,
  sleep: () => Promise.resolve(),
  startServer: async () => {
    server = await startFixtureServer({
      inputs: {
        content: () => ({
          athlete: {
            email: "athlete@example.com",
            first_name: "Kirill",
            last_name: "Provorov",
          },
          capturedAt: "2026-12-14T09:41:00.000Z",
          profile: {
            age: 32,
            gender: "male",
            height: 180,
            measurement_system: "metric",
            weight: 82,
          },
        }),
        library: {
          bundle: { exercises: [...EXERCISES, CURL], version: 2 },
          lookup: (pathname) =>
            pathname === CURL_CLIP
              ? { contentType: "video/mp4", file: pathname, size: 4 }
              : null,
          manifest: {
            firstPages: { uk: { slugs: SLUGS, total: SLUGS.length } },
          },
        },
      },
      port: 0,
      scenes: captureScenes,
    });

    return server;
  },
});

const TARGET = {
  appLanguage: "uk",
  folder: "uk-UA",
  region: "UA",
  scene: "library",
} as const;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "attempt-"));
  server = null;
  settings.clear();
  device = {
    appLanguage: "uk",
    displayed: [0, 1, 2, 3, 4, 5, 6, 7],
    launches: "yes",
    languageTag: "uk-UA",
    regionCode: "UA",
    rows: 8,
    screen: null,
    videos: [],
  };
});

afterEach(() => {
  rmSync(dir, { force: true, recursive: true });
});

describe("one attempt", () => {
  it("writes the Bare screenshot when the Scene shows, in its language, with its media", async () => {
    await expect(runAttempt(TARGET, dependencies())).resolves.toEqual({
      ok: true,
    });
    expect(existsSync(path.join(dir, "bare.png"))).toBe(true);
    expect(settings.get("AppleLanguages")).toBe('("uk-UA")');
  });

  it("reports a timed out Maestro flow without starting another driver for the hierarchy", async () => {
    const commands: string[] = [];

    const result = await runAttempt(TARGET, {
      ...dependencies(),
      run: (file, args, options) => {
        if (file === "maestro") {
          commands.push(args[2] ?? "");

          return Promise.resolve({ status: null, stderr: "", stdout: "" });
        }

        return run(file, args, options);
      },
    });

    expect(commands).toEqual(["test"]);
    expect(result).toEqual({
      ok: false,
      problems: [
        {
          message: "Maestro timed out running the Scene flow",
          reason: "device-unavailable",
        },
      ],
    });
    expect(existsSync(path.join(dir, "bare.png"))).toBe(false);
  });

  it("waits for the app's startup report after a quick launch-only flow", async () => {
    let started = false;

    const result = await runAttempt(TARGET, {
      ...dependencies(),
      run: (file, args, options) =>
        file === "maestro" && args[2] === "test"
          ? Promise.resolve(ok())
          : run(file, args, options),
      sleep: async () => {
        if (!started) {
          started = true;
          await launchApp();
        }
      },
    });

    expect(result).toEqual({ ok: true });
    expect(started).toBe(true);
  });

  it.each([false, true])(
    "rejects a failed Maestro command even if the app displays the expected content (interaction: %s)",
    async (interaction) => {
      const deps = dependencies();

      if (interaction) {
        mkdirSync(deps.flowsDir);
        writeFileSync(path.join(deps.flowsDir, "library.yaml"), "test");
      }

      const result = await runAttempt(TARGET, {
        ...deps,
        run: async (file, args, options) => {
          const answer = await run(file, args, options);

          return file === "maestro" && args[2] === "test"
            ? { ...answer, status: 1 }
            : answer;
        },
      });

      expect(result).toMatchObject({
        ok: false,
        problems: [
          interaction
            ? { detail: "interaction-flow-failed", reason: "missing-content" }
            : { reason: "device-unavailable" },
        ],
      });
      expect(existsSync(path.join(dir, "bare.png"))).toBe(false);
    }
  );

  it("waits for three screenshots in a row to match, past a pause in a change", async () => {
    let shot = 0;

    await expect(
      runAttempt(TARGET, {
        ...dependencies(),
        decodePng: () => {
          shot += 1;

          return {
            ...decodePng(),
            pixels: new Uint8Array([shot <= 2 ? 1 : 2]),
          };
        },
      })
    ).resolves.toEqual({ ok: true });
    expect(readFileSync(path.join(dir, "bare.png"), "utf-8")).toBe(
      "screen-5.png"
    );
  });

  it("takes an app iOS never launched for an unavailable device, not a crash", async () => {
    device = { ...device, launches: "never" };
    const result = await runAttempt(TARGET, dependencies());

    expect(result.ok ? null : reasonOf(result.problems)).toBe(
      "device-unavailable"
    );
    expect(
      result.ok ? null : result.problems.map(({ reason }) => reason)
    ).not.toContain("app-crashed");
  });

  it("takes an app that asked for its Scene, then never reported, for a crash", async () => {
    device = { ...device, launches: "crashes" };
    const result = await runAttempt(TARGET, dependencies());

    expect(result.ok ? null : reasonOf(result.problems)).toBe("app-crashed");
  });

  it("fails an app in another language as the wrong language, writing no screenshot", async () => {
    device = {
      ...device,
      appLanguage: "en",
      languageTag: "en-US",
      regionCode: "US",
    };

    const result = await runAttempt(TARGET, dependencies());

    expect(result.ok ? null : reasonOf(result.problems)).toBe("wrong-language");
    expect(existsSync(path.join(dir, "bare.png"))).toBe(false);
  });

  it("fails a thumbnail that never showed as missing media", async () => {
    device = { ...device, displayed: [0, 1, 2, 3, 5, 6, 7] };

    const result = await runAttempt(TARGET, dependencies());

    expect(result).toEqual({
      ok: false,
      problems: [
        {
          message: `${thumbnailOf(4)} was never displayed`,
          reason: "missing-media",
        },
      ],
    });
    expect(existsSync(path.join(dir, "bare.png"))).toBe(false);
  });

  it("fails a required row that isn't on screen as missing content", async () => {
    device = { ...device, rows: 4 };

    const result = await runAttempt(TARGET, dependencies());

    expect(result.ok ? null : reasonOf(result.problems)).toBe(
      "missing-content"
    );
  });

  it("refuses a folder naming another region than the capture's", async () => {
    const result = await runAttempt(
      { ...TARGET, region: "PT" },
      dependencies()
    );

    expect(result.ok ? null : reasonOf(result.problems)).toBe("wrong-language");
  });

  it("names content that didn't load as missing content", async () => {
    const result = await runAttempt(
      { ...TARGET, appLanguage: "ja", folder: "ja-JP", region: "JP" },
      dependencies()
    );

    expect(result).toEqual({
      ok: false,
      problems: [
        {
          message: "the Library snapshot has no first page in ja",
          reason: "missing-content",
        },
      ],
    });
  });

  it("records the cause when the screen never settles too", async () => {
    let shot = 0;
    device = {
      ...device,
      appLanguage: "en",
      languageTag: "en-US",
      regionCode: "US",
    };

    const result = await runAttempt(TARGET, {
      ...dependencies(),
      decodePng: () => {
        shot += 1;

        return { ...decodePng(), pixels: new Uint8Array([shot]) };
      },
    });

    expect(
      result.ok ? null : result.problems.map(({ reason }) => reason)
    ).toEqual(expect.arrayContaining(["wrong-language", "loading"]));
    expect(result.ok ? null : reasonOf(result.problems)).toBe("wrong-language");
  });

  it("ends an earlier attempt's app before picking the Scene, so its requests count for no launch", async () => {
    const ended: number[] = [];

    const result = await runAttempt(TARGET, {
      ...dependencies(),
      run: async (file, args, options) => {
        if (args[1] === "terminate") {
          ended.push(server?.ledger().launch ?? -1);
        }

        return await run(file, args, options);
      },
    });

    expect(result).toEqual({ ok: true });
    // Ended while the server had picked no Scene yet.
    expect(ended).toEqual([0]);
  });

  it("refuses a Mac without the capture app", async () => {
    const result = await runAttempt(TARGET, {
      ...dependencies(),
      app: path.join(dir, "missing.app"),
    });

    expect(result.ok ? null : reasonOf(result.problems)).toBe(
      "device-unavailable"
    );
  });

  it("says why in words that name no one and quote nothing the Scene shows", async () => {
    device = { ...device, appLanguage: "en", displayed: [] };

    const result = await runAttempt(TARGET, dependencies());

    const said = result.ok
      ? ""
      : result.problems.map(({ message }) => message).join("\n");

    expect(said).not.toContain("athlete@example.com");
    expect(said).not.toContain("Приклад");
    expect(said).not.toContain("Kirill");
  });
});

describe("one attempt at an Exercise detail", () => {
  const CURL_TARGET = { ...TARGET, scene: "exercise-cable-bar-curl" } as const;

  /** A screen with a grey figure in the clip, and a seconds-old answer. */
  const SHOWN = new Uint8Array(BARE_SIZE.width * BARE_SIZE.height * 4);

  for (let y = 0; y < BARE_SIZE.height; y += 1) {
    for (let x = 0; x < BARE_SIZE.width; x += 1) {
      const figure = x > 500 && x < 700;
      const value = inClip(x, y) ? (figure ? 120 : 236) : 18;
      SHOWN.set([value, value, value, 255], (y * BARE_SIZE.width + x) * 4);
    }
  }

  const BLANK = new Uint8Array(SHOWN.length).map((_, index) =>
    index % 4 === 3 ? 255 : 236
  );

  const exerciseDependencies = (pixels = SHOWN): AttemptDependencies => ({
    ...dependencies(),
    decodePng: () => ({ ...decodePng(), pixels }),
  });

  beforeEach(() => {
    device = {
      ...device,
      displayed: [],
      screen: CURL_SCREEN,
      videos: [{ path: CURL_CLIP, seconds: 105.5 / 30, status: "held" }],
    };
  });

  it("writes the Bare screenshot with its clip held at its frame", async () => {
    await expect(
      runAttempt(CURL_TARGET, exerciseDependencies())
    ).resolves.toEqual({ ok: true });
    expect(existsSync(path.join(dir, "bare.png"))).toBe(true);
  });

  it("waits for a late description in the same launch without replaying the flow", async () => {
    const commands: string[] = [];

    const result = await runAttempt(CURL_TARGET, {
      ...exerciseDependencies(),
      run: (file, args, options) => {
        if (file === "maestro") {
          commands.push(args[2] ?? "");
          device.screen =
            commands.length === 2 ? CURL_SCREEN.slice(0, 5) : CURL_SCREEN;
        }

        return run(file, args, options);
      },
    });

    expect(commands).toEqual(["test", "hierarchy", "hierarchy"]);
    expect(result).toEqual({ ok: true });
  });

  it("bounds the wait and never combines incomplete screens into one passing capture", async () => {
    let reads = 0;

    const result = await runAttempt(CURL_TARGET, {
      ...exerciseDependencies(),
      run: (file, args, options) => {
        if (file === "maestro" && args[2] === "hierarchy") {
          reads += 1;
          device.screen = CURL_SCREEN.filter((_, index) => index !== reads % 2);
        }

        return run(file, args, options);
      },
    });

    expect(reads).toBe(3);
    expect(result).toMatchObject({
      ok: false,
      problems: [{ reason: "missing-content" }],
    });
    expect(existsSync(path.join(dir, "bare.png"))).toBe(false);
  });

  it("ends a failed hold without waiting for another report or screenshots", async () => {
    device = {
      ...device,
      videos: [{ path: CURL_CLIP, seconds: 0, status: "failed" }],
    };
    const waits: number[] = [];

    const result = await runAttempt(CURL_TARGET, {
      ...exerciseDependencies(),
      sleep: (ms) => {
        waits.push(ms);

        return Promise.resolve();
      },
    });

    expect(result).toMatchObject({
      ok: false,
      problems: [{ detail: "video-hold-failed", reason: "missing-media" }],
    });
    expect(waits).toEqual([]);
    expect(existsSync(path.join(dir, "bare.png"))).toBe(false);
  });

  it("fails a clip that never held, another clip, or one held elsewhere, as missing media", async () => {
    const other = CURL_CLIP.replace("cable-bar-curl", "machine-pulldown");

    for (const videos of [
      [],
      [{ path: CURL_CLIP, seconds: null, status: "failed" }],
      [{ path: other, seconds: 105.5 / 30, status: "held" }],
      [{ path: CURL_CLIP, seconds: 0, status: "held" }],
    ]) {
      device = { ...device, videos };

      // oxlint-disable-next-line eslint/no-await-in-loop -- one attempt after another
      const result = await runAttempt(CURL_TARGET, exerciseDependencies());

      expect(result.ok ? null : reasonOf(result.problems)).toBe(
        "missing-media"
      );
      expect(existsSync(path.join(dir, "bare.png"))).toBe(false);
    }
  });

  it("fails a blank player as missing media, though the app said it held", async () => {
    const result = await runAttempt(CURL_TARGET, exerciseDependencies(BLANK));

    expect(result).toEqual({
      ok: false,
      problems: [
        {
          detail: "video-blank",
          message: `${CURL_CLIP} shows a blank player`,
          reason: "missing-media",
        },
      ],
    });
    expect(existsSync(path.join(dir, "bare.png"))).toBe(false);
  });

  it("fails the description off screen, or a note in Add Note's place, as missing content", async () => {
    device = {
      ...device,
      screen: CURL_SCREEN.filter(({ label }) => label !== "Опис згинання"),
    };

    const result = await runAttempt(CURL_TARGET, exerciseDependencies());

    expect(result).toEqual({
      ok: false,
      problems: [
        {
          message: `"short-description" isn't on screen`,
          reason: "missing-content",
        },
      ],
    });
  });
});
