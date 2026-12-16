/**
 * The capture's simulator: iPhone 18 Pro on iOS 27.2 and nothing else, in
 * the capture's iOS language and region, dark, at the default text size,
 * with full signal and battery and 9:41 in the region's own clock. Every
 * setting is read back after it's made, so a capture never relies on what
 * `simctl` was asked for: the device has to say so.
 */
import { z } from "zod";

import type { RunCommand } from "./commands";
import { failAttempt } from "./reasons";

/** The one device and runtime the screenshots are captured on. */
export const CAPTURE_DEVICE = {
  name: "Fitme Capture",
  runtime: "com.apple.CoreSimulator.SimRuntime.iOS-27-2",
  type: "com.apple.CoreSimulator.SimDeviceType.iPhone-18-Pro",
} as const;

/** iOS's default text size, as `simctl ui content_size` names it. */
const DEFAULT_CONTENT_SIZE = "large";

const SIMCTL_TIMEOUT_MS = 180_000;

const simctlListSchema = z.object({
  devices: z.record(
    z.string(),
    z.array(
      z.object({
        deviceTypeIdentifier: z.string().optional(),
        isAvailable: z.boolean().optional(),
        name: z.string(),
        state: z.string(),
        udid: z.string(),
      })
    )
  ),
  devicetypes: z.array(z.object({ identifier: z.string() })),
  runtimes: z.array(
    z.object({ identifier: z.string(), isAvailable: z.boolean() })
  ),
});

/** The simulator `simctl` calls, failing the attempt when one fails. */
const simctl = async (
  run: RunCommand,
  args: readonly string[],
  what: string
) => {
  const result = await run("xcrun", ["simctl", ...args], {
    timeoutMs: SIMCTL_TIMEOUT_MS,
  });

  if (result.status !== 0) {
    failAttempt("device-unavailable", `simctl couldn't ${what}`);
  }

  return result.stdout;
};

/**
 * The capture device's UDID, made once if it isn't there yet. Refuses a Mac
 * without the iOS 27.2 runtime or the iPhone 18 Pro, rather than capture on
 * anything else.
 */
export const findDevice = async (run: RunCommand): Promise<string> => {
  const listed = simctlListSchema.safeParse(
    JSON.parse(await simctl(run, ["list", "-j"], "list its devices"))
  );

  if (!listed.success) {
    return failAttempt("device-unavailable", "simctl listed no devices");
  }

  const { devices, devicetypes, runtimes } = listed.data;

  if (
    !runtimes.some(
      ({ identifier, isAvailable }) =>
        identifier === CAPTURE_DEVICE.runtime && isAvailable
    )
  ) {
    return failAttempt("device-unavailable", "no iOS 27.2 simulator runtime");
  }

  if (
    !devicetypes.some(({ identifier }) => identifier === CAPTURE_DEVICE.type)
  ) {
    return failAttempt("device-unavailable", "no iPhone 18 Pro simulator");
  }

  const found = (devices[CAPTURE_DEVICE.runtime] ?? []).find(
    (device) =>
      device.name === CAPTURE_DEVICE.name &&
      device.deviceTypeIdentifier === CAPTURE_DEVICE.type &&
      device.isAvailable !== false
  );

  if (found) {
    return found.udid;
  }

  const created = await simctl(
    run,
    [
      "create",
      CAPTURE_DEVICE.name,
      CAPTURE_DEVICE.type,
      CAPTURE_DEVICE.runtime,
    ],
    "create the capture device"
  );

  return created.trim();
};

/**
 * The iOS settings of a capture folder (`zh-Hant-TW`): its preferred
 * language as the folder names it, and its locale, the language with its
 * script and the region after an underscore (`zh-Hant_TW`).
 */
export const iosLocaleOf = (folder: string) => {
  const groups = /^(?<language>.+)-(?<region>[A-Z]{2})$/u.exec(folder)?.groups;

  if (groups?.language === undefined || groups.region === undefined) {
    return failAttempt("device-unavailable", `no region in "${folder}"`);
  }

  return {
    language: folder,
    locale: `${groups.language}_${groups.region}`,
    region: groups.region,
  };
};

/** One `defaults read -g` value as text: an array's items, or a string. */
export const parseDefaultsValue = (text: string): string[] => {
  const trimmed = text.trim();

  if (!trimmed.startsWith("(")) {
    return trimmed === "" ? [] : [trimmed];
  }

  return trimmed
    .slice(1, -1)
    .split(",")
    .map((item) => item.trim().replaceAll(/^"|"$/gu, ""))
    .filter((item) => item !== "");
};

const readGlobal = async (run: RunCommand, udid: string, key: string) => {
  const result = await run(
    "xcrun",
    ["simctl", "spawn", udid, "defaults", "read", "-g", key],
    { timeoutMs: SIMCTL_TIMEOUT_MS }
  );

  return result.status === 0 ? parseDefaultsValue(result.stdout) : [];
};

const isBooted = async (run: RunCommand, udid: string) => {
  const listed = simctlListSchema.safeParse(
    JSON.parse(await simctl(run, ["list", "-j"], "list its devices"))
  );

  return (
    listed.success &&
    Object.values(listed.data.devices)
      .flat()
      .some((device) => device.udid === udid && device.state === "Booted")
  );
};

/**
 * Puts the device in a folder's language and region: written to iOS's own
 * global settings (what the Settings app changes, so every App language is
 * reachable, Maestro's list or not), then the device restarted so iOS, the
 * status bar included, starts in them. A device already in them, and
 * booted, is left running.
 */
export const setLanguage = async (
  run: RunCommand,
  udid: string,
  folder: string
) => {
  const { language, locale } = iosLocaleOf(folder);
  const booted = await isBooted(run, udid);

  if (booted) {
    const [languages, locales] = await Promise.all([
      readGlobal(run, udid, "AppleLanguages"),
      readGlobal(run, udid, "AppleLocale"),
    ]);

    if (
      languages.length === 1 &&
      languages[0] === language &&
      locales[0] === locale
    ) {
      return;
    }
  } else {
    await simctl(run, ["boot", udid], "boot the capture device");
    await simctl(run, ["bootstatus", udid, "-b"], "wait for it to boot");
  }

  await simctl(
    run,
    [
      "spawn",
      udid,
      "defaults",
      "write",
      "-g",
      "AppleLanguages",
      "-array",
      language,
    ],
    "set its language"
  );
  await simctl(
    run,
    [
      "spawn",
      udid,
      "defaults",
      "write",
      "-g",
      "AppleLocale",
      "-string",
      locale,
    ],
    "set its region"
  );
  await simctl(run, ["shutdown", udid], "restart the capture device");
  await simctl(run, ["boot", udid], "restart the capture device");
  await simctl(run, ["bootstatus", udid, "-b"], "wait for it to boot");
};

/**
 * The status bar's clock: the instant that is 9:41 on the capture's day in
 * the Mac's time zone, which the simulator shows in its own region's format
 * (`9:41`, `09:41`).
 */
export const statusBarInstant = (capturedAt: string): string => {
  const day = new Date(capturedAt);

  return new Date(
    day.getUTCFullYear(),
    day.getUTCMonth(),
    day.getUTCDate(),
    9,
    41
  ).toISOString();
};

/** The status bar override's readback shows 9:41, in whatever format. */
const CLOCK_READBACK = /Time:\s*\D*0?9\D41\b/u;

/** Full Wi-Fi and cellular signal, a full battery, no carrier name. */
const STATUS_BAR = [
  "--dataNetwork",
  "wifi",
  "--wifiMode",
  "active",
  "--wifiBars",
  "3",
  "--cellularMode",
  "active",
  "--cellularBars",
  "4",
  "--operatorName",
  "",
  "--batteryState",
  "discharging",
  "--batteryLevel",
  "100",
] as const;

/**
 * Prepares the capture device for one attempt and checks every setting by
 * reading it back: the folder's language and region, dark appearance, the
 * default text size, and the status bar at 9:41 with full signal and battery.
 */
export const prepareDevice = async (
  run: RunCommand,
  {
    capturedAt,
    folder,
    udid,
  }: { capturedAt: string; folder: string; udid: string }
) => {
  await setLanguage(run, udid, folder);

  const { language, locale } = iosLocaleOf(folder);

  const [languages, locales] = await Promise.all([
    readGlobal(run, udid, "AppleLanguages"),
    readGlobal(run, udid, "AppleLocale"),
  ]);

  if (languages[0] !== language || locales[0] !== locale) {
    failAttempt("wrong-language", `the device isn't in ${folder}`);
  }

  await simctl(run, ["ui", udid, "appearance", "dark"], "turn on dark mode");
  await simctl(
    run,
    ["ui", udid, "content_size", DEFAULT_CONTENT_SIZE],
    "set the default text size"
  );
  await simctl(
    run,
    [
      "status_bar",
      udid,
      "override",
      "--time",
      statusBarInstant(capturedAt),
      ...STATUS_BAR,
    ],
    "set the status bar"
  );

  const [appearance, contentSize, statusBar] = await Promise.all([
    simctl(run, ["ui", udid, "appearance"], "read its appearance"),
    simctl(run, ["ui", udid, "content_size"], "read its text size"),
    simctl(run, ["status_bar", udid, "list"], "read its status bar"),
  ]);

  if (appearance.trim() !== "dark") {
    failAttempt("device-unavailable", "the device isn't in dark mode");
  }

  if (contentSize.trim() !== DEFAULT_CONTENT_SIZE) {
    failAttempt(
      "device-unavailable",
      "the device isn't at the default text size"
    );
  }

  if (
    !CLOCK_READBACK.test(statusBar) ||
    !statusBar.includes("Battery Level: 100") ||
    !statusBar.includes("WiFi Bars: 3") ||
    !statusBar.includes("Cell Bars: 4")
  ) {
    failAttempt("device-unavailable", "the status bar override didn't take");
  }
};

/**
 * Ends the capture app an earlier attempt left running, if it is: still on
 * screen, it would go on reaching the fixture server (Arnold's session stream
 * reconnects by itself) and be taken for this attempt's app. A device with
 * nothing to end answers an error, which is no problem here.
 */
export const terminateApp = async (
  run: RunCommand,
  { bundleId, udid }: { bundleId: string; udid: string }
) => {
  await run("xcrun", ["simctl", "terminate", udid, bundleId], {
    timeoutMs: SIMCTL_TIMEOUT_MS,
  });
};

/** Installs the capture app afresh: nothing of an earlier attempt is left. */
export const installApp = async (
  run: RunCommand,
  { app, bundleId, udid }: { app: string; bundleId: string; udid: string }
) => {
  await run("xcrun", ["simctl", "uninstall", udid, bundleId], {
    timeoutMs: SIMCTL_TIMEOUT_MS,
  });
  await simctl(run, ["install", udid, app], "install the capture app");
};
