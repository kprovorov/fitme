import { describe, expect, it } from "@jest/globals";

import type { CommandResult, RunCommand } from "~/capture/driver/commands";
import {
  findDevice,
  iosLocaleOf,
  parseDefaultsValue,
  prepareDevice,
  setLanguage,
  statusBarInstant,
} from "~/capture/driver/device";
import { attemptFlow } from "~/capture/driver/flow";
import { AttemptFailureError, reasonOf } from "~/capture/driver/reasons";

const ok = (stdout = ""): CommandResult => ({ status: 0, stderr: "", stdout });

const RUNTIME = "com.apple.CoreSimulator.SimRuntime.iOS-27-2";
const TYPE = "com.apple.CoreSimulator.SimDeviceType.iPhone-18-Pro";

const listing = ({
  devices = [],
  runtime = true,
  type = true,
}: {
  devices?: { name: string; state: string; udid: string }[];
  runtime?: boolean;
  type?: boolean;
}) =>
  JSON.stringify({
    devices: {
      [RUNTIME]: devices.map((device) => ({
        ...device,
        deviceTypeIdentifier: TYPE,
        isAvailable: true,
      })),
    },
    devicetypes: type ? [{ identifier: TYPE }] : [],
    runtimes: runtime ? [{ identifier: RUNTIME, isAvailable: true }] : [],
  });

/** A fake `xcrun simctl`: answers by the command, recording every call. */
const fakeSimctl = (answers: (args: readonly string[]) => CommandResult) => {
  const calls: string[] = [];

  const run: RunCommand = (_file, args) => {
    calls.push(args.join(" "));

    return Promise.resolve(answers(args.slice(1)));
  };

  return { calls, run };
};

const reasonOfFailure = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AttemptFailureError) {
      return reasonOf(error.problems);
    }
  }

  return null;
};

describe("the capture device", () => {
  it("refuses a Mac without the iOS 27.2 runtime or the iPhone 18 Pro", async () => {
    const noRuntime = fakeSimctl(() => ok(listing({ runtime: false })));
    const noType = fakeSimctl(() => ok(listing({ type: false })));

    await expect(reasonOfFailure(findDevice(noRuntime.run))).resolves.toBe(
      "device-unavailable"
    );
    await expect(reasonOfFailure(findDevice(noType.run))).resolves.toBe(
      "device-unavailable"
    );
  });

  it("uses its own device, making it once", async () => {
    const existing = fakeSimctl(() =>
      ok(
        listing({
          devices: [
            { name: "Fitme Capture", state: "Shutdown", udid: "UDID-1" },
          ],
        })
      )
    );

    const missing = fakeSimctl((args) =>
      args[0] === "create" ? ok("UDID-2\n") : ok(listing({}))
    );

    await expect(findDevice(existing.run)).resolves.toBe("UDID-1");
    await expect(findDevice(missing.run)).resolves.toBe("UDID-2");
    expect(missing.calls).toContain(
      `simctl create Fitme Capture ${TYPE} ${RUNTIME}`
    );
  });

  it("names each folder's iOS language and locale, scripts and all", () => {
    expect(iosLocaleOf("zh-Hant-TW")).toEqual({
      language: "zh-Hant-TW",
      locale: "zh-Hant_TW",
      region: "TW",
    });
    expect(iosLocaleOf("ca-ES")).toEqual({
      language: "ca-ES",
      locale: "ca_ES",
      region: "ES",
    });
    expect(iosLocaleOf("pt-PT").locale).toBe("pt_PT");
  });

  it("reads iOS's settings back", () => {
    expect(parseDefaultsValue('(\n    "uk-UA"\n)\n')).toEqual(["uk-UA"]);
    expect(parseDefaultsValue("uk_UA\n")).toEqual(["uk_UA"]);
  });

  it("shows 9:41 on the capture's day in the Mac's time zone", () => {
    const instant = new Date(statusBarInstant("2026-12-14T09:41:00.000Z"));

    expect([
      instant.getFullYear(),
      instant.getMonth(),
      instant.getDate(),
    ]).toEqual([2026, 11, 14]);
    expect([instant.getHours(), instant.getMinutes()]).toEqual([9, 41]);
  });

  it("restarts the device in the folder's language and checks every setting", async () => {
    const settings = new Map<string, string>([
      ["AppleLanguages", '("en-US")'],
      ["AppleLocale", "en_US"],
    ]);

    const device = fakeSimctl((args) => {
      const [command, , ...rest] = args;

      if (command === "list") {
        return ok(
          listing({
            devices: [{ name: "Fitme Capture", state: "Booted", udid: "U" }],
          })
        );
      }

      if (command === "spawn" && rest[1] === "read") {
        return ok(settings.get(rest[3] ?? "") ?? "");
      }

      if (command === "spawn" && rest[1] === "write") {
        settings.set(
          rest[3] ?? "",
          rest[4] === "-array" ? `("${rest[5]}")` : (rest[5] ?? "")
        );

        return ok();
      }

      if (command === "ui" && args.length === 3) {
        return ok(args[2] === "appearance" ? "dark\n" : "large\n");
      }

      if (command === "status_bar" && args[2] === "list") {
        return ok(
          "Time: 09:41\nWiFi Mode: 3, WiFi Bars: 3\nCell Mode: 3, Cell Bars: 4\nBattery State: 1, Battery Level: 100\n"
        );
      }

      return ok();
    });

    // A CI warmup and the following attempt share just one locale restart.
    await setLanguage(device.run, "U", "uk-UA");
    expect(device.calls).toContain("simctl shutdown U");
    await prepareDevice(device.run, {
      capturedAt: "2026-12-14T09:41:00.000Z",
      folder: "uk-UA",
      udid: "U",
    });

    expect(
      device.calls.filter((call) => call === "simctl shutdown U")
    ).toHaveLength(1);
    expect(settings.get("AppleLanguages")).toBe('("uk-UA")');
    expect(settings.get("AppleLocale")).toBe("uk_UA");
    expect(device.calls).toEqual(
      expect.arrayContaining([
        "simctl shutdown U",
        "simctl boot U",
        "simctl ui U appearance dark",
        "simctl ui U content_size large",
      ])
    );
  });

  it("fails a status bar that didn't take", async () => {
    const device = fakeSimctl((args) => {
      if (args[0] === "list") {
        return ok(
          listing({
            devices: [{ name: "Fitme Capture", state: "Booted", udid: "U" }],
          })
        );
      }

      if (args[0] === "spawn") {
        return ok(args.includes("AppleLanguages") ? '("de-DE")' : "de_DE");
      }

      if (args[0] === "ui" && args.length === 3) {
        return ok(args[2] === "appearance" ? "dark" : "large");
      }

      return ok("Time: 10:00\n");
    });

    await expect(
      reasonOfFailure(
        prepareDevice(device.run, {
          capturedAt: "2026-12-14T09:41:00.000Z",
          folder: "de-DE",
          udid: "U",
        })
      )
    ).resolves.toBe("device-unavailable");
    // Already in German: no restart.
    expect(device.calls).not.toContain("simctl shutdown U");
  });
});

describe("the attempt's flow", () => {
  it("only launches a Scene without gestures, leaving localized content to the hierarchy check", () => {
    expect(attemptFlow(null).split("\n")).toEqual([
      "appId: com.fitmeproject.ios.capture",
      "---",
      "- launchApp:",
      "    clearState: false",
      "",
    ]);
  });

  it("still requires the Scene's own interactions and lets them settle", () => {
    const flow = attemptFlow("/flows/scenes/bench-press.yaml");

    expect(flow).toContain(
      '    clearState: false\n- runFlow: "/flows/scenes/bench-press.yaml"\n- waitForAnimationToEnd:'
    );
    expect(flow).not.toContain("extendedWaitUntil");
  });
});

describe("the attempt's reason", () => {
  it("names the cause before what it causes", () => {
    expect(
      reasonOf([
        { message: "", reason: "missing-content" },
        { message: "", reason: "wrong-language" },
        { message: "", reason: "missing-media" },
      ])
    ).toBe("wrong-language");
    expect(reasonOf([])).toBeNull();
  });
});
