import { PostHog } from "posthog-node";
import type { EventMessage } from "posthog-node";

interface Failures {
  /** Thrown by every `capture`. */
  capture?: Error;
  /** Rejects every `flush` with an error, or leaves it pending forever. */
  flush?: Error | "hang";
}

/**
 * A PostHog client that sends nothing: it records every event handed to
 * `capture`, as the MCP analytics SDK built it, and every `flush`. Only those
 * two are overridden, the only methods the SDK calls on its client; the rest
 * is the real posthog-node client.
 */
export class RecordingPostHog extends PostHog {
  readonly captured: EventMessage[] = [];

  #flushCalls = 0;
  readonly #failures: Failures;
  readonly #waiters: { count: number; resolve: () => void }[] = [];

  constructor(failures: Failures = {}) {
    super("phc_test", { host: "http://posthog.invalid" });
    this.#failures = failures;
  }

  override capture(message: EventMessage): void {
    if (this.#failures.capture) {
      throw this.#failures.capture;
    }

    this.captured.push(structuredClone(message));
  }

  override flush(): Promise<void> {
    this.#flushCalls += 1;

    for (const waiter of this.#waiters.filter(
      ({ count }) => count <= this.#flushCalls
    )) {
      waiter.resolve();
    }

    if (this.#failures.flush === "hang") {
      // A flush PostHog never answers
      return new Promise<void>(() => {
        // Never settles
      });
    }

    return this.#failures.flush
      ? Promise.reject(this.#failures.flush)
      : Promise.resolve();
  }

  /**
   * Resolves once `flush` has been called `count` times in all, so a test
   * waits for the request's background flush itself rather than for a timer.
   * Every event the SDK captured for a request is handed to `capture` before
   * its `flush` is called.
   */
  flushed(count = 1): Promise<void> {
    if (this.#flushCalls >= count) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      this.#waiters.push({ count, resolve });
    });
  }
}
