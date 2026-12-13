import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * The capture build's bundle identifier (ADR 0031): its own app on the
 * simulator, never mistaken for Fitme or sharing its data.
 */
export const CAPTURE_BUNDLE_IDENTIFIER = "com.fitmeproject.ios.capture";

/**
 * The capture build (`FITME_CAPTURE=1`, `capture/README.md`): Fitme as it is,
 * as another app. It claims none of Fitme's links or associated domains and
 * no Sign in with Apple, so nothing meant for Fitme reaches it.
 */
const asCaptureBuild = (config: ExpoConfig): ExpoConfig => {
  const { associatedDomains: _domains, ...ios } = config.ios ?? {};

  return {
    ...config,
    android: { ...config.android, package: CAPTURE_BUNDLE_IDENTIFIER },
    ios: {
      ...ios,
      bundleIdentifier: CAPTURE_BUNDLE_IDENTIFIER,
      usesAppleSignIn: false,
    },
    name: "Fitme Capture",
    plugins: (config.plugins ?? []).filter(
      (plugin) => plugin !== "expo-apple-authentication"
    ),
    scheme: "fitme-capture",
  };
};

const appConfig = ({ config }: ConfigContext): ExpoConfig => {
  const resolved: ExpoConfig = {
    ...config,
    extra: {
      ...config.extra,
      EXPO_PUBLIC_CLERK_GOOGLE_IOS_CLIENT_ID:
        process.env.EXPO_PUBLIC_CLERK_GOOGLE_IOS_CLIENT_ID,
      EXPO_PUBLIC_CLERK_GOOGLE_IOS_URL_SCHEME:
        process.env.EXPO_PUBLIC_CLERK_GOOGLE_IOS_URL_SCHEME,
      EXPO_PUBLIC_CLERK_GOOGLE_WEB_CLIENT_ID:
        process.env.EXPO_PUBLIC_CLERK_GOOGLE_WEB_CLIENT_ID,
    },
    name: config.name ?? "Fitme Project",
    slug: config.slug ?? "fitme-project",
  };

  return process.env.FITME_CAPTURE === "1"
    ? asCaptureBuild(resolved)
    : resolved;
};

export default appConfig;
