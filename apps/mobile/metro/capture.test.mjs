import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import {
  CAPTURE_ALIASES,
  CAPTURE_APP_DIR,
  isCaptureBuild,
  withCaptureBuild,
} from "./capture.mjs";

const APP_FILE = path.join(import.meta.dirname, "..", "app", "_layout.tsx");

/**
 * A Metro config whose resolver answers whatever it was asked for, so a test
 * sees which specifier reached it.
 */
const recordingConfig = () => ({
  resolver: {
    resolveRequest: (
      /** @type {unknown} */ _context,
      /** @type {string} */ moduleName
    ) => ({ asked: moduleName }),
  },
  transformer: { kept: true },
});

/** @param {string} moduleName @param {string} origin */
const resolveWith = (
  /** @type {ReturnType<typeof recordingConfig>} */ config,
  moduleName,
  origin = APP_FILE
) =>
  config.resolver.resolveRequest(
    { originModulePath: origin, resolveRequest: () => null },
    moduleName,
    "ios"
  );

void describe("the capture build switch", () => {
  void it("is on only for FITME_CAPTURE=1", () => {
    assert.equal(isCaptureBuild({ FITME_CAPTURE: "1" }), true);

    for (const value of [undefined, "", "0", "false", "true", "yes"]) {
      assert.equal(isCaptureBuild({ FITME_CAPTURE: value }), false, value);
    }
  });

  void it("leaves a production config exactly as it was", () => {
    const config = recordingConfig();

    assert.equal(withCaptureBuild(config, {}), config);
    assert.equal(withCaptureBuild(config, { FITME_CAPTURE: "0" }), config);
  });
});

void describe("the capture build's resolver", () => {
  const config = withCaptureBuild(recordingConfig(), { FITME_CAPTURE: "1" });

  void it("swaps every service and the seam for its capture module", () => {
    for (const [specifier, file] of Object.entries(CAPTURE_ALIASES)) {
      assert.deepEqual(resolveWith(config, specifier), { asked: file });
    }

    assert.deepEqual(resolveWith(config, "@clerk/expo"), {
      asked: path.join(CAPTURE_APP_DIR, "clerk.ts"),
    });
    assert.deepEqual(resolveWith(config, "~/lib/capture"), {
      asked: path.join(CAPTURE_APP_DIR, "runtime.tsx"),
    });
  });

  void it("points at capture modules that exist", () => {
    for (const file of Object.values(CAPTURE_ALIASES)) {
      assert.ok(existsSync(file), file);
    }
  });

  void it("resolves everything else as the app does", () => {
    for (const specifier of ["react-native", "~/lib/mmkv", "expo-router"]) {
      assert.deepEqual(resolveWith(config, specifier), { asked: specifier });
    }
  });

  void it("lets a capture module import the package it wraps", () => {
    const origin = path.join(CAPTURE_APP_DIR, "expo-video.ts");

    assert.deepEqual(resolveWith(config, "expo-video", origin), {
      asked: "expo-video",
    });
  });

  void it("keeps the rest of the config", () => {
    assert.deepEqual(config.transformer, { kept: true });
  });

  void it("falls back to Metro's resolver when the config has none", () => {
    const bare = withCaptureBuild({}, { FITME_CAPTURE: "1" });
    /** @type {string[]} */
    const asked = [];

    bare.resolver?.resolveRequest?.(
      {
        originModulePath: APP_FILE,
        resolveRequest: (_context, moduleName) => {
          asked.push(moduleName);

          return null;
        },
      },
      "posthog-react-native",
      "ios"
    );

    assert.deepEqual(asked, [CAPTURE_ALIASES["posthog-react-native"]]);
  });
});

void describe("the capture build's app config", async () => {
  // Node strips app.config.ts's types itself; it imports nothing at run time.
  const { CAPTURE_BUNDLE_IDENTIFIER, default: appConfig } =
    await import("../app.config.ts");

  const appJson = JSON.parse(
    readFileSync(path.join(import.meta.dirname, "..", "app.json"), "utf-8")
  ).expo;

  /** @param {string | undefined} capture `FITME_CAPTURE`, or unset. */
  const configWith = (capture) => {
    const previous = process.env.FITME_CAPTURE;

    if (capture === undefined) {
      delete process.env.FITME_CAPTURE;
    } else {
      process.env.FITME_CAPTURE = capture;
    }

    try {
      return appConfig({ config: appJson });
    } finally {
      if (previous === undefined) {
        delete process.env.FITME_CAPTURE;
      } else {
        process.env.FITME_CAPTURE = previous;
      }
    }
  };

  void it("is Fitme's own without the switch", () => {
    for (const capture of [undefined, "0", "true"]) {
      const config = configWith(capture);

      assert.equal(config.ios.bundleIdentifier, "com.fitmeproject.ios");
      assert.deepEqual(config.scheme, appJson.scheme);
      assert.deepEqual(
        config.ios.associatedDomains,
        appJson.ios.associatedDomains
      );
    }
  });

  void it("is another app with the switch, claiming none of Fitme's links", () => {
    const config = configWith("1");

    assert.equal(config.ios.bundleIdentifier, CAPTURE_BUNDLE_IDENTIFIER);
    assert.equal(config.android.package, CAPTURE_BUNDLE_IDENTIFIER);
    assert.notEqual(CAPTURE_BUNDLE_IDENTIFIER, "com.fitmeproject.ios");
    assert.equal(config.scheme, "fitme-capture");
    assert.equal(config.ios.associatedDomains, undefined);
    assert.equal(config.ios.usesAppleSignIn, false);
  });
});
