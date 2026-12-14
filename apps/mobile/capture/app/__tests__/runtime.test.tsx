import { describe, expect, it, jest } from "@jest/globals";
import { screen } from "@testing-library/react-native";
import { Slot } from "expo-router";
import { Text } from "react-native";
import { z } from "zod";

// The capture modules standing in for Clerk and RevenueCat, as the capture
// bundle has them in their place (`metro/capture.mjs`).
import { useUser } from "~/capture/app/clerk";
import { HOLD_SETTLE_MS } from "~/capture/app/clock-hold";
import Purchases from "~/capture/app/purchases";
import { CAPTURE_ORIGIN, CAPTURE_PATHS } from "~/capture/contract";
import type { CaptureReport, CaptureStartup } from "~/capture/contract";
import { storage } from "~/lib/mmkv";
import { fileSystem } from "~/test-utils/in-memory-file-system";
import { renderRouter } from "~/test-utils/render-router";

jest.mock(
  "expo-file-system",
  () =>
    jest.requireActual<typeof import("~/test-utils/in-memory-file-system")>(
      "~/test-utils/in-memory-file-system"
    ).fileSystemModule
);

jest.mock("expo-image", () => ({
  Image: {
    clearDiskCache: () => Promise.resolve(true),
    clearMemoryCache: () => Promise.resolve(true),
  },
}));

const SCENE: CaptureStartup = {
  clockHold: null,
  launch: 2,
  media: { videoSeconds: null },
  now: "2026-11-21T09:41:00.000Z",
  pro: "renewing",
  route: "/",
  scene: "smoke",
  user: {
    createdAt: "2025-03-14T12:00:00.000Z",
    email: "sam.capture@example.com",
    firstName: "Sam",
    imageUrl: "http://127.0.0.1:48731/capture/media/photo.png",
    lastName: "Capture",
  },
};

/** What reached the network under the runtime's guard, and what it answered. */
const sent: { body?: string; url: string }[] = [];

let startupAnswer: { body: unknown; status: number } = {
  body: SCENE,
  status: 200,
};

const reportOf = (body: string | undefined) =>
  // SAFETY: the runtime's own reports, written from `CaptureReport`.
  JSON.parse(body ?? "null") as CaptureReport;

const reports = () =>
  sent.flatMap(({ body, url }) =>
    url === `${CAPTURE_ORIGIN}${CAPTURE_PATHS.report}` ? [reportOf(body)] : []
  );

/**
 * The device's `fetch` as the runtime finds it: it records every request and
 * answers the startup record.
 */
const deviceFetch = (input: RequestInfo | URL, init?: RequestInit) => {
  // The runtime and these tests only ever send a URL as text.
  const url = z.string().parse(input);
  sent.push({ body: z.string().optional().parse(init?.body), url });

  const { body, status } =
    url === `${CAPTURE_ORIGIN}${CAPTURE_PATHS.startup}`
      ? startupAnswer
      : { body: {}, status: 200 };

  return Promise.resolve(Response.json(body, { status }));
};

/** The URLs the device's `XMLHttpRequest` opened. */
const opened: string[] = [];

/** The device's `XMLHttpRequest` as the runtime finds it: it records opens. */
class DeviceXMLHttpRequest {
  readonly opened = opened;

  open(_method: string, url: string | URL) {
    this.opened.push(url.toString());
  }
}

// The device as the runtime finds it when it loads: its `fetch` and its
// `XMLHttpRequest` (Jest has none), of which the runtime overrides `open`.
globalThis.fetch = deviceFetch;

Object.assign(globalThis, { XMLHttpRequest: DeviceXMLHttpRequest });

/**
 * Loads the runtime, as the capture bundle's root layout does, first: once
 * per test file, the first call clearing the device as it loads.
 */
const loadRuntime = () =>
  jest.requireActual<typeof import("~/capture/app/runtime")>(
    "~/capture/app/runtime"
  );

const SignedIn = () => {
  const { user } = useUser();

  return <Text>{user?.fullName}</Text>;
};

/**
 * The app as the capture build's root layout renders it, on the real
 * expo-router: the gate around every route, the Workout tab at `/`.
 */
const renderApp = async () => {
  const { CaptureGate } = loadRuntime();

  await renderRouter(
    {
      _layout: () => (
        <CaptureGate>
          <Slot />
        </CaptureGate>
      ),
      index: () => <SignedIn />,
      profile: () => <Text>Profile screen</Text>,
    },
    "/"
  );
};

describe("the capture runtime", () => {
  it("empties the device's storage as it loads, reporting names only, then its language", async () => {
    fileSystem.reset();
    fileSystem.write("file:///memory/document/arnold-attachments/a.jpg", "jpg");
    fileSystem.write("file:///memory/cache/thumbnail.png", "png");
    fileSystem.write("file:///memory/document/mmkv/mmkv.default", "mmkv");
    storage.set("arnold.conversation.v2.user_test.session", "saved");
    storage.set("exercises.en.summary.example-press", "cached");

    loadRuntime();

    expect(storage.getAllKeys()).toEqual([]);
    // MMKV's own files stay, emptied by MMKV itself.
    expect(fileSystem.filesUnder("file:///memory")).toEqual([
      "file:///memory/document/mmkv/mmkv.default",
    ]);

    // It reports what it cleared once the Scene has started.
    await renderApp();
    await screen.findByText("Sam Capture");

    expect(reports()).toEqual([
      {
        documents: ["arnold-attachments", "thumbnail.png"],
        kind: "cleared",
        launch: 2,
        storageKeys: expect.arrayContaining([
          "arnold.conversation.v2.user_test.session",
          "exercises.en.summary.example-press",
        ]),
      },
      // Then the language and region iOS launched it in, and its App language.
      {
        appLanguage: "en",
        kind: "locale",
        languageTag: "en-US",
        launch: 2,
        regionCode: "US",
        uses24hourClock: false,
      },
    ]);
  });

  it("starts the Scene's User, Subscription and clock before the app renders", async () => {
    startupAnswer = { body: SCENE, status: 200 };

    await renderApp();
    await screen.findByText("Sam Capture");

    const info = await Purchases.getCustomerInfo();
    expect(Object.keys(info.entitlements.active)).toEqual(["Fitme Pro"]);

    const elapsed = Date.now() - Date.parse(SCENE.now);
    expect(elapsed).toBeGreaterThanOrEqual(0);
    expect(elapsed).toBeLessThan(60_000);
    expect(new Date().toISOString().slice(0, 10)).toBe("2026-11-21");
    expect(new Date("2020-01-02T00:00:00.000Z").getUTCFullYear()).toBe(2020);
  });

  it("holds the Scene's clock once its write is answered, then moves it on", async () => {
    const path = "/v1/workout-session-sets/set-2";

    startupAnswer = {
      body: {
        ...SCENE,
        clockHold: { advanceSeconds: 36, after: { method: "PATCH", path } },
      },
      status: 200,
    };

    await renderApp();
    await screen.findByText("Sam Capture");

    // Another request leaves it running; the Scene's write holds it.
    await fetch(`${CAPTURE_ORIGIN}${path}`);
    await fetch(`${CAPTURE_ORIGIN}${path}`, { method: "PATCH" });
    const held = Date.now();

    await new Promise((resolve) => {
      setTimeout(resolve, HOLD_SETTLE_MS / 2);
    });
    expect(Date.now()).toBe(held);

    await new Promise((resolve) => {
      setTimeout(resolve, HOLD_SETTLE_MS);
    });
    expect(Date.now()).toBe(held + 36_000);
  });

  it("opens the Scene's route", async () => {
    startupAnswer = { body: { ...SCENE, route: "/profile" }, status: 200 };

    await renderApp();
    const profile = await screen.findByText("Profile screen");

    expect(profile).toBeOnTheScreen();
  });

  it("refuses a request off this machine, reporting where it was going", async () => {
    loadRuntime();
    sent.length = 0;

    await expect(
      fetch("https://api.fitmeproject.com/v1/profile?search=typed")
    ).rejects.toThrow(`The capture build only reaches ${CAPTURE_ORIGIN}`);
    await expect(fetch(`${CAPTURE_ORIGIN}/v1/profile`)).resolves.toBeDefined();

    expect(sent.map(({ url }) => url)).toEqual([
      `${CAPTURE_ORIGIN}${CAPTURE_PATHS.report}`,
      `${CAPTURE_ORIGIN}/v1/profile`,
    ]);
    expect(reports()).toEqual([
      { kind: "blocked", url: "https://api.fitmeproject.com/v1/profile" },
    ]);
  });

  it("refuses to open an XMLHttpRequest off this machine", () => {
    loadRuntime();
    sent.length = 0;
    opened.length = 0;

    const offMachine = new XMLHttpRequest();
    const local = new XMLHttpRequest();

    expect(() => {
      offMachine.open("GET", "https://example.com/data");
    }).toThrow(`The capture build only reaches ${CAPTURE_ORIGIN}`);
    local.open("GET", `${CAPTURE_ORIGIN}/v1/profile`);

    expect(opened).toEqual([`${CAPTURE_ORIGIN}/v1/profile`]);
    expect(reports()).toEqual([
      { kind: "blocked", url: "https://example.com/data" },
    ]);
  });

  it("shows and reports a Scene that couldn't start, rendering nothing of the app", async () => {
    startupAnswer = { body: { error: "no scene picked" }, status: 409 };
    sent.length = 0;

    await renderApp();
    await screen.findByText("No Scene to start (409)");

    expect(screen.queryByText("Sam Capture")).toBeNull();
    expect(reports()).toEqual([
      { kind: "failure", message: "No Scene to start (409)" },
    ]);
  });
});
