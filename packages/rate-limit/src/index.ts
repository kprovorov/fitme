import { setTimeout as delay } from "node:timers/promises";

import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { waitUntil } from "@vercel/functions";

/** Longer than this, the limiter counts as down and the request is served uncounted. */
export const LIMITER_TIMEOUT_MS = 1000;

const MS_PER_SECOND = 1000;

/**
 * A timer firing this much later than it was due means the event loop was
 * blocked (a cold instance building the Library holds it for over a second),
 * not that the limiter was slow.
 */
const STALL_TOLERANCE_MS = 50;

/**
 * When a stall-tolerant timer last fired late: the end of the stall it saw.
 * Shared, so every wait that was due during that stall (the race in
 * `checkRateLimit` and Upstash's abort signal alike) decides the same way,
 * whichever of them measured it.
 */
let lastStallEndedAt = Number.NEGATIVE_INFINITY;

/**
 * Waits `ms`, but not through an event-loop stall. A synchronous stall delays
 * every timer, and Node runs due timers before it reads the sockets, so a
 * plain timer would end the wait with the limiter's answer already sitting
 * unread. A wait whose timer was due during a stall gets one more `ms`, in
 * which that answer is read; a limiter that's really down still times out.
 */
const stallTolerantDelay = async (
  ms: number,
  options: { ref?: boolean; signal?: AbortSignal } = {}
) => {
  const due = performance.now() + ms;
  await delay(ms, undefined, options);
  const firedAt = performance.now();

  if (firedAt - due > STALL_TOLERANCE_MS) {
    lastStallEndedAt = firedAt;
  }

  if (due <= lastStallEndedAt && lastStallEndedAt <= firedAt) {
    await delay(ms, undefined, options);
  }
};

/**
 * `AbortSignal.timeout(ms)`, but through `stallTolerantDelay`, so an Upstash
 * call answered during a stall isn't aborted as it's read. Its timer doesn't
 * keep the process alive.
 */
const stallTolerantTimeoutSignal = (ms: number) => {
  const controller = new AbortController();

  void (async () => {
    await stallTolerantDelay(ms, { ref: false });
    controller.abort(
      new DOMException(`Signal timed out after ${ms} ms`, "TimeoutError")
    );
  })();

  return controller.signal;
};

/** How many requests one bucket may make per fixed window. */
export interface RateLimit {
  limit: number;
  windowMs: number;
}

/** One counted request: whether it may be served, and if not, when to retry. */
export type RateLimitResult =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number };

/**
 * Counts requests per bucket key (the caller picks it: a User id today, a
 * credential later); throws (or never settles) when its store is down.
 */
export interface RateLimiter {
  limit: (key: string) => Promise<RateLimitResult>;
}

/** Whole seconds until `resetAt`, at least 1, for `Retry-After`. */
const secondsUntil = (resetAt: number, now: number) =>
  Math.max(1, Math.ceil((resetAt - now) / MS_PER_SECOND));

/**
 * A fixed window per key, kept in this instance's memory: for local
 * development and tests, where each instance counting alone doesn't matter.
 */
export const memoryRateLimiter = ({
  limit,
  now = Date.now,
  windowMs,
}: RateLimit & { now?: () => number }): RateLimiter => {
  const windows = new Map<string, { count: number; resetAt: number }>();

  return {
    limit: async (key) => {
      const time = now();
      let window = windows.get(key);

      if (!window || time >= window.resetAt) {
        window = { count: 0, resetAt: time + windowMs };
        windows.set(key, window);
      }

      window.count += 1;

      return await Promise.resolve<RateLimitResult>(
        window.count <= limit
          ? { allowed: true }
          : {
              allowed: false,
              retryAfterSeconds: secondsUntil(window.resetAt, time),
            }
      );
    },
  };
};

/**
 * A limiter's configuration: its limit, the Upstash key prefix (naming the
 * app and bucket), and how long an Upstash call may take before it's aborted:
 * the same `timeoutMs` the app gives `checkRateLimit`, so a request served
 * uncounted stays uncounted.
 */
export interface RateLimiterOptions extends RateLimit {
  prefix: string;
  timeoutMs?: number;
}

/** A fixed window per key in Upstash Redis, shared by every instance. */
export const upstashRateLimiter = ({
  limit,
  prefix,
  timeoutMs = LIMITER_TIMEOUT_MS,
  token,
  url,
  windowMs,
}: RateLimiterOptions & { token: string; url: string }): RateLimiter => {
  const ratelimit = new Ratelimit({
    // Upstash's Rate Limit Analytics dashboard: who's counted, who's refused.
    analytics: true,
    limiter: Ratelimit.fixedWindow(limit, `${windowMs} ms`),
    prefix,
    redis: new Redis({
      // No retries: a slow Upstash would hold every request past our timeout.
      retry: false,
      // Each call gets its own signal, so a request served uncounted can't
      // still increment the window once Upstash answers.
      signal: () => stallTolerantTimeoutSignal(timeoutMs),
      token,
      url,
    }),
    // Fails would pass silently (`reason: "timeout"`); `checkRateLimit` times
    // out itself so an outage gets reported.
    timeout: 0,
  });

  return {
    limit: async (key) => {
      const { pending, reset, success } = await ratelimit.limit(key);
      // The analytics write, after the response: a serverless instance that
      // freezes once it's answered would drop it otherwise.
      waitUntil(
        (async () => {
          try {
            await pending;
          } catch (error) {
            console.warn("Rate limit analytics write failed", error);
          }
        })()
      );

      return success
        ? { allowed: true }
        : {
            allowed: false,
            retryAfterSeconds: secondsUntil(reset, Date.now()),
          };
    },
  };
};

/**
 * Production: `NODE_ENV=production`, except a Vercel preview, which runs with
 * it too but isn't (only Production gets Upstash).
 */
const isProduction = (env: Record<string, string | undefined>) =>
  env.NODE_ENV === "production" && env.VERCEL_ENV !== "preview";

/**
 * Upstash when it's configured (`UPSTASH_REDIS_REST_URL`,
 * `UPSTASH_REDIS_REST_TOKEN`). Outside production without it (a Vercel
 * preview included), an in-memory limiter; in production, missing
 * configuration throws, so a misconfigured deployment fails at startup
 * instead of serving without limits.
 */
export const rateLimiterFromEnv = (
  env: Record<string, string | undefined>,
  options: RateLimiterOptions
): RateLimiter => {
  const url = env.UPSTASH_REDIS_REST_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN;

  if (url !== undefined && url !== "" && token !== undefined && token !== "") {
    return upstashRateLimiter({ ...options, token, url });
  }

  if (isProduction(env)) {
    throw new Error(
      "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are required in production"
    );
  }

  return memoryRateLimiter(options);
};

const withTimeout = async <T>(promise: Promise<T>, ms: number) => {
  const controller = new AbortController();

  const timeout = async (): Promise<never> => {
    await stallTolerantDelay(ms, { signal: controller.signal });
    throw new Error(`Rate limiter timed out after ${ms} ms`);
  };

  try {
    return await Promise.race([promise, timeout()]);
  } finally {
    controller.abort();
  }
};

/**
 * Counts one request in `key`'s bucket. A limiter that throws or takes over
 * `timeoutMs` allows the request (fail open) and reports the failure, so a
 * store outage never locks anyone out. Time the event loop spent blocked
 * isn't counted against the limiter (see `stallTolerantDelay`).
 */
export const checkRateLimit = async ({
  key,
  limiter,
  reportError,
  timeoutMs = LIMITER_TIMEOUT_MS,
}: {
  key: string;
  limiter: RateLimiter;
  reportError: (error: Error) => Promise<void>;
  timeoutMs?: number;
}): Promise<RateLimitResult> => {
  try {
    return await withTimeout(limiter.limit(key), timeoutMs);
  } catch (error) {
    await reportError(
      new Error("Rate limiter failed, serving uncounted", { cause: error })
    );

    return { allowed: true };
  }
};
