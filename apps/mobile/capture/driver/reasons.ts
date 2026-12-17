/**
 * Why an attempt failed, as the capture run records it (`scripts/
 * marketing-run.mjs`' `DRIVER_REASONS`): the attempt writes one of these,
 * alone, to the `reason` file in its directory.
 */
export const attemptReasons = [
  "device-unavailable",
  "app-crashed",
  "wrong-language",
  "unexpected-request",
  "missing-media",
  "overlay",
  "loading",
  "missing-content",
  "clipped",
] as const;

export type AttemptReason = (typeof attemptReasons)[number];

/**
 * One thing wrong with an attempt, in words safe for any log: Scene ids, App
 * languages, Exercise slugs, element ids and paths only, never the text a
 * Scene shows, the Library's content or the athlete's email.
 */
export interface AttemptProblem {
  /** A fixed diagnostic safe for public CI, even when message has a private path. */
  readonly detail?:
    | `media-http-${number}`
    | "video-unreported"
    | "video-load-failed"
    | "video-hold-failed"
    | "video-wrong-frame"
    | "video-wrong-source"
    | "video-blank"
    | "video-no-area"
    | "request-clipped"
    | "set-row-covered"
    | "interaction-flow-failed";
  readonly message: string;
  readonly reason: AttemptReason;
}

/**
 * The reason an attempt records, of all its problems: the first in
 * `attemptReasons`' order, which puts a cause before what it causes (a wrong
 * language before the content it leaves missing).
 */
export const reasonOf = (
  problems: readonly AttemptProblem[]
): AttemptReason | null =>
  attemptReasons.find((reason) =>
    problems.some((problem) => problem.reason === reason)
  ) ?? null;

/** An attempt that can't go on, carrying what's wrong. */
export class AttemptFailureError extends Error {
  override readonly name = "AttemptFailureError";
  readonly problems: readonly AttemptProblem[];

  constructor(problems: readonly AttemptProblem[]) {
    super(problems.map(({ message }) => message).join("; "));
    this.problems = problems;
  }
}

/**
 * Fails the attempt for one reason. Typed as a declared `never`, so a call
 * narrows what follows it.
 */
export const failAttempt: (reason: AttemptReason, message: string) => never = (
  reason,
  message
) => {
  throw new AttemptFailureError([{ message, reason }]);
};
