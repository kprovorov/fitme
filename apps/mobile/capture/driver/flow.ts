/**
 * The Maestro flow one attempt runs, written into the attempt's own
 * directory: launch the capture app without clearing it (its runtime starts
 * the Scene clean itself), wait for the Scene's content and wait for the
 * screen to stop moving. A Scene with a final interaction of its own
 * (`flows/scenes/<id>.yaml`) runs it first and has its content waited for
 * after it: what it must show can be what the flow brings on screen (a
 * folded Routine bringing the request above it back), so none of it may be
 * waited for before, and the flow waits, from launch, for whatever it acts
 * on itself. Whether the content is whole, in order and uncovered is the
 * driver's to check afterwards, from the hierarchy.
 */
import type { ExpectedElement, SceneExpectation } from "../server/scene";

/** The capture app's bundle identifier (`app.config.ts`). */
export const CAPTURE_BUNDLE_ID = "com.fitmeproject.ios.capture";

/** How long the app may take to launch and show its first content. */
const LAUNCH_TIMEOUT_MS = 60_000;

/** How long each further element may take to show. */
const ELEMENT_TIMEOUT_MS = 10_000;

const REGEX_SPECIAL = /[$()*+.?[\\\]^{|}]/gu;

/** What may follow the label: a comma and the rest of the element's text. */
const LABEL_TAIL = String.raw`(,[\s\S]*)?`;

/**
 * Maestro's pattern for an element showing `expected` (its text is matched
 * as a regular expression): its label, or its label, a comma and more.
 */
export const textPattern = (expected: { readonly label: string }) =>
  `${expected.label.replaceAll(REGEX_SPECIAL, String.raw`\$&`)}${LABEL_TAIL}`;

const waitFor = (expected: ExpectedElement, timeout: number) => [
  "- extendedWaitUntil:",
  "    visible:",
  // JSON's string is YAML's double-quoted scalar.
  ...(expected.label === undefined
    ? []
    : [
        `      text: ${JSON.stringify(textPattern({ label: expected.label }))}`,
      ]),
  ...(expected.testId === undefined
    ? []
    : [`      id: ${JSON.stringify(expected.testId)}`]),
  `    timeout: ${timeout}`,
];

/** The elements to wait for: the visible ones, then the list's required. */
const awaited = (expectation: SceneExpectation): ExpectedElement[] => [
  ...expectation.visible,
  ...(expectation.list?.items.slice(0, expectation.list.required) ?? []),
];

/** The attempt's flow, as YAML. */
export const attemptFlow = ({
  expectation,
  sceneFlow,
}: {
  readonly expectation: SceneExpectation;
  /** The Scene's own final interaction, an absolute path, if it has one. */
  readonly sceneFlow: string | null;
}): string => {
  const [first, ...rest] = awaited(expectation);

  const waitForRest = rest.flatMap((expected) =>
    waitFor(expected, ELEMENT_TIMEOUT_MS)
  );

  // The Scene's flow waits for the app itself, so its content only needs the
  // further elements' time.
  const content = sceneFlow
    ? [
        `- runFlow: ${JSON.stringify(sceneFlow)}`,
        ...(first ? waitFor(first, ELEMENT_TIMEOUT_MS) : []),
        ...waitForRest,
      ]
    : [...(first ? waitFor(first, LAUNCH_TIMEOUT_MS) : []), ...waitForRest];

  return [
    `appId: ${CAPTURE_BUNDLE_ID}`,
    "---",
    "- launchApp:",
    "    clearState: false",
    ...content,
    "- waitForAnimationToEnd:",
    `    timeout: ${ELEMENT_TIMEOUT_MS}`,
    "",
  ].join("\n");
};
