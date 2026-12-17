/** The capture app's bundle identifier (`app.config.ts`). */
export const CAPTURE_BUNDLE_ID = "com.fitmeproject.ios.capture";

/**
 * Maestro launches the app and runs any required gestures. Each Scene flow
 * waits for the controls it uses. The driver checks the resulting content
 * together in one hierarchy, so an earlier per-label wait cannot time out
 * on a screen that is still rendering.
 */
export const attemptFlow = (sceneFlow: string | null): string =>
  [
    `appId: ${CAPTURE_BUNDLE_ID}`,
    "---",
    "- launchApp:",
    "    clearState: false",
    ...(sceneFlow
      ? [
          `- runFlow: ${JSON.stringify(sceneFlow)}`,
          "- waitForAnimationToEnd:",
          "    timeout: 10000",
        ]
      : []),
    "",
  ].join("\n");
