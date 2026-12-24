/// <reference types="node" />

/**
 * The capture build's switch (ADR 0031, `capture/README.md`): with
 * `FITME_CAPTURE=1` in Metro's environment, the bundle takes the capture
 * modules under `capture/app/` in place of the services they stand in for
 * (Clerk, RevenueCat, PostHog, the image view and the video player) and of
 * the app's capture seam (`lib/capture.tsx`). Without it, Metro's config is
 * left exactly as it was, so no other build can hold a capture module: the
 * switch is read when the bundle is made, never at run time.
 */

import path from "node:path";

/** The environment variable that makes a bundle the capture build's. */
export const CAPTURE_SWITCH = "FITME_CAPTURE";

/**
 * Whether `env` asks for the capture build: exactly `1`, so a stray value
 * (`0`, `false`, empty) never makes one.
 *
 * @param {Record<string, string | undefined>} env The build's environment.
 * @returns {boolean} Whether to bundle the capture modules.
 */
export const isCaptureBuild = (env) => env[CAPTURE_SWITCH] === "1";

const APP_ROOT = path.join(import.meta.dirname, "..");

/** The capture modules' directory; its own imports are never swapped. */
export const CAPTURE_APP_DIR = path.join(APP_ROOT, "capture", "app");

/**
 * Each import the capture build swaps, by the specifier the app writes, for
 * the capture module standing in for it.
 *
 * @type {Readonly<Record<string, string>>}
 */
export const CAPTURE_ALIASES = Object.freeze(
  Object.fromEntries(
    Object.entries({
      "@clerk/expo": "clerk.ts",
      "@clerk/expo/apple": "clerk-sign-in.ts",
      "@clerk/expo/google": "clerk-sign-in.ts",
      "@clerk/expo/legacy": "clerk-sign-in.ts",
      "@clerk/expo/token-cache": "clerk-token-cache.ts",
      "@/lib/capture": "runtime.tsx",
      "expo-image": "expo-image.ts",
      "expo-video": "expo-video.ts",
      "posthog-react-native": "posthog.ts",
      "react-native-purchases": "purchases.ts",
      "react-native-purchases-ui": "purchases-ui.ts",
      "~/lib/capture": "runtime.tsx",
    }).map(([specifier, file]) => [specifier, path.join(CAPTURE_APP_DIR, file)])
  )
);

/**
 * @typedef {{ originModulePath: string, resolveRequest: Resolve }} ResolutionContext
 * @typedef {(context: ResolutionContext, moduleName: string, platform: string | null) => unknown} Resolve
 */

/**
 * The capture module an import resolves to, or `null` to resolve it as the
 * app does: an import from a capture module itself is never swapped, so one
 * can wrap the real package (`expo-video`).
 *
 * @param {string} moduleName The specifier as written.
 * @param {string} originModulePath The importing file.
 * @returns {string | null} The capture module's path, or `null`.
 */
export const captureAliasFor = (moduleName, originModulePath) => {
  if (originModulePath.startsWith(`${CAPTURE_APP_DIR}${path.sep}`)) {
    return null;
  }

  return CAPTURE_ALIASES[moduleName] ?? null;
};

/**
 * Metro's config for the build `env` asks for: unchanged, or with its
 * resolver swapping the capture modules in, ahead of whatever resolver the
 * config already had (uniwind's), which then resolves the capture module's
 * path as it would any other.
 *
 * @template {{ resolver?: { resolveRequest?: Resolve | null } }} Config The type of the config passed in.
 * @param {Config} config Metro's config.
 * @param {Record<string, string | undefined>} env The build's environment.
 * @returns {Config} The config to bundle with.
 */
export const withCaptureBuild = (config, env) => {
  if (!isCaptureBuild(env)) {
    return config;
  }

  const upstream = config.resolver?.resolveRequest;

  return {
    ...config,
    resolver: {
      ...config.resolver,
      /** @type {Resolve} */
      resolveRequest: (context, moduleName, platform) => {
        const resolve = upstream ?? context.resolveRequest;
        const alias = captureAliasFor(moduleName, context.originModulePath);

        return resolve(context, alias ?? moduleName, platform);
      },
    },
  };
};
