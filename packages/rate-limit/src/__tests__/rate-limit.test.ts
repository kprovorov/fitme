import { afterEach, assert, describe, expect, it, vi } from "vitest";

import {
  checkRateLimit,
  memoryRateLimiter,
  rateLimiterFromEnv,
  upstashRateLimiter,
} from "../index";
import type { RateLimiter, RateLimitResult } from "../index";

/** What the limiter left to `waitUntil` (Upstash's analytics writes). */
const leftToWaitUntil = vi.hoisted((): Promise<unknown>[] => []);

vi.mock(import("@vercel/functions"), () => ({
  waitUntil: (promise: Promise<unknown>) => {
    leftToWaitUntil.push(promise);
  },
}));

const MINUTE_MS = 60_000;

const perMinute = (limit: number) => ({ limit, windowMs: MINUTE_MS });

/** A clock tests move by hand. */
const fakeClock = (start = Date.UTC(2026, 9, 23)) => {
  let time = start;

  return {
    advance: (ms: number) => {
      time += ms;
    },
    now: () => time,
  };
};

const limitTimes = async (
  limiter: RateLimiter,
  key: string,
  times: number
): Promise<boolean[]> => {
  if (times <= 0) {
    return [];
  }

  const result = await limiter.limit(key);
  const remaining = await limitTimes(limiter, key, times - 1);

  return [result.allowed, ...remaining];
};

const recorder = () => {
  const reported: Error[] = [];

  const reportError: Parameters<
    typeof checkRateLimit
  >[0]["reportError"] = async (cause) => {
    assert.instanceOf(cause, Error);
    reported.push(cause);

    await Promise.resolve();
  };

  return { reportError, reported };
};

/**
 * Holds the event loop for `ms`, as a cold instance building the Library
 * does: every timer due meanwhile fires late, and I/O answered meanwhile is
 * read only after the timers.
 */
const blockEventLoop = (ms: number) => {
  const end = performance.now() + ms;

  while (performance.now() < end) {
    // Busy: nothing else runs until this returns.
  }
};

/** Settles in the check phase, after the timers: like an answer read off a socket. */
const afterIo = async <T>(value: T, delayMs = 10) =>
  await new Promise<T>((resolve) => {
    setTimeout(() => {
      setImmediate(() => {
        resolve(value);
      });
    }, delayMs);
  });

describe("memory rate limiter", () => {
  it("allows the limit within a window, then refuses with the seconds left", async () => {
    const clock = fakeClock();
    const limiter = memoryRateLimiter({ ...perMinute(3), now: clock.now });

    const allowed = await limitTimes(limiter, "user_alice", 3);
    clock.advance(45_000);

    expect(allowed).toStrictEqual([true, true, true]);
    await expect(limiter.limit("user_alice")).resolves.toStrictEqual({
      allowed: false,
      retryAfterSeconds: 15,
    });
  });

  it("rounds Retry-After up, never below a second", async () => {
    const clock = fakeClock();
    const limiter = memoryRateLimiter({ ...perMinute(1), now: clock.now });

    await limiter.limit("user_alice");
    clock.advance(MINUTE_MS - 1);

    await expect(limiter.limit("user_alice")).resolves.toStrictEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
  });

  it("starts a new window once the last one ends", async () => {
    const clock = fakeClock();
    const limiter = memoryRateLimiter({ ...perMinute(2), now: clock.now });

    await limitTimes(limiter, "user_alice", 3);
    clock.advance(MINUTE_MS);

    await expect(limitTimes(limiter, "user_alice", 3)).resolves.toStrictEqual([
      true,
      true,
      false,
    ]);
  });

  it("takes the window as a parameter", async () => {
    const clock = fakeClock();

    const limiter = memoryRateLimiter({
      limit: 1,
      now: clock.now,
      windowMs: 10_000,
    });

    await limiter.limit("user_alice");
    clock.advance(4000);

    await expect(limiter.limit("user_alice")).resolves.toStrictEqual({
      allowed: false,
      retryAfterSeconds: 6,
    });
    clock.advance(6000);
    await expect(limiter.limit("user_alice")).resolves.toStrictEqual({
      allowed: true,
    });
  });

  it("counts each key in its own bucket", async () => {
    const clock = fakeClock();
    const limiter = memoryRateLimiter({ ...perMinute(1), now: clock.now });

    await limitTimes(limiter, "user:user_alice", 2);

    await expect(limiter.limit("user:user_bob")).resolves.toStrictEqual({
      allowed: true,
    });
    await expect(limiter.limit("client:abc")).resolves.toStrictEqual({
      allowed: true,
    });
  });
});

describe("rate limiter from environment", () => {
  const options = { ...perMinute(120), prefix: "test:user" };

  it("refuses to start in production without Upstash", () => {
    expect(() =>
      rateLimiterFromEnv({ NODE_ENV: "production" }, options)
    ).toThrow(
      "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are required in production"
    );
    expect(() =>
      rateLimiterFromEnv(
        {
          NODE_ENV: "production",
          UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
        },
        options
      )
    ).toThrow(
      "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are required in production"
    );
    expect(() =>
      rateLimiterFromEnv(
        { NODE_ENV: "production", UPSTASH_REDIS_REST_TOKEN: "token" },
        options
      )
    ).toThrow(
      "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are required in production"
    );
  });

  it("uses the in-memory limiter with the given limit outside production without Upstash", async () => {
    const limiter = rateLimiterFromEnv(
      { NODE_ENV: "development" },
      { ...perMinute(2), prefix: "test:user" }
    );

    await expect(limitTimes(limiter, "user_alice", 3)).resolves.toStrictEqual([
      true,
      true,
      false,
    ]);
  });

  it("uses the in-memory limiter on a Vercel preview without Upstash", async () => {
    const limiter = rateLimiterFromEnv(
      { NODE_ENV: "production", VERCEL_ENV: "preview" },
      { ...perMinute(2), prefix: "test:user" }
    );

    await expect(limitTimes(limiter, "user_alice", 3)).resolves.toStrictEqual([
      true,
      true,
      false,
    ]);
  });

  it("uses Upstash in production when it's configured", () => {
    expect(() =>
      rateLimiterFromEnv(
        {
          NODE_ENV: "production",
          UPSTASH_REDIS_REST_TOKEN: "token",
          UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
        },
        options
      )
    ).not.toThrow();
  });
});

describe("rate limit checks", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("answers the limiter's result for the key", async () => {
    const { reportError, reported } = recorder();

    const limit = vi.fn<RateLimiter["limit"]>(
      async () =>
        await Promise.resolve({
          allowed: false,
          retryAfterSeconds: 30,
        })
    );

    const result = await checkRateLimit({
      key: "user_alice",
      limiter: { limit },
      reportError,
    });

    expect(result).toStrictEqual({ allowed: false, retryAfterSeconds: 30 });
    expect(limit).toHaveBeenCalledWith("user_alice");
    expect(reported).toStrictEqual([]);
  });

  it("allows and reports when the limiter throws", async () => {
    const { reportError, reported } = recorder();
    const outage = new Error("Upstash is down");

    const result = await checkRateLimit({
      key: "user_alice",
      limiter: {
        limit: async () => await Promise.reject(outage),
      },
      reportError,
    });

    expect(result).toStrictEqual({ allowed: true });
    expect(reported).toHaveLength(1);
    expect(reported[0].message).toBe("Rate limiter failed, serving uncounted");
    expect(reported[0].cause).toBe(outage);
  });

  it("allows and reports when the limiter takes over a second", async () => {
    vi.useFakeTimers();
    const { reportError, reported } = recorder();

    const pending = checkRateLimit({
      key: "user_alice",
      limiter: { limit: async () => await Promise.race([]) },
      reportError,
    });

    await vi.advanceTimersByTimeAsync(999);
    expect(reported).toStrictEqual([]);
    await vi.advanceTimersByTimeAsync(1);

    await expect(pending).resolves.toStrictEqual({ allowed: true });
    expect(reported).toHaveLength(1);
    expect(reported[0].cause).toStrictEqual(
      new Error("Rate limiter timed out after 1000 ms")
    );
  });

  it("takes the timeout as a parameter", async () => {
    vi.useFakeTimers();
    const { reportError, reported } = recorder();

    const pending = checkRateLimit({
      key: "user_alice",
      limiter: { limit: async () => await Promise.race([]) },
      reportError,
      timeoutMs: 50,
    });

    await vi.advanceTimersByTimeAsync(50);

    await expect(pending).resolves.toStrictEqual({ allowed: true });
    expect(reported[0].cause).toStrictEqual(
      new Error("Rate limiter timed out after 50 ms")
    );
  });
});

/** Whether a command is the fixed window's script, the call counting a request. */
const isWindowScript = (command: unknown) =>
  Array.isArray(command) && (command[0] === "evalsha" || command[0] === "eval");

/**
 * Upstash's answer to one command: the fixed window's script says this is
 * the first request of 10, anything else answers 1.
 */
const upstashResult = (command: unknown) => ({
  result: isWindowScript(command) ? [1, 10] : 1,
});

const isPipeline = (url: string) =>
  url.endsWith("/pipeline") || url.endsWith("/multi-exec");

/** The commands of one Upstash REST request. */
const upstashCommands = (url: string, init: RequestInit): unknown[] => {
  const body: unknown =
    typeof init.body === "string" ? JSON.parse(init.body) : undefined;

  return isPipeline(url) && Array.isArray(body) ? body : [body];
};

/** Upstash's REST answer: one result, or one per command of a pipeline. */
const upstashAnswer = (url: string, init: RequestInit) => {
  const results = upstashCommands(url, init).map(upstashResult);

  return isPipeline(url) ? results : results[0];
};

/**
 * Upstash's REST endpoint, answering after I/O unless the call is aborted
 * first. Another request holds the instance while the request-counting call
 * is in flight.
 */
const upstashDuringStall = async (url: string, init: RequestInit) =>
  await new Promise<Response>((resolve, reject) => {
    init.signal?.addEventListener("abort", () => {
      reject(new Error("Upstash call aborted", { cause: init.signal?.reason }));
    });

    const answer = async () => {
      await afterIo(undefined);
      resolve(Response.json(upstashAnswer(url, init)));
    };

    void answer();

    if (upstashCommands(url, init).some(isWindowScript)) {
      blockEventLoop(300);
    }
  });

describe("rate limit checks during an event-loop stall", () => {
  afterEach(async () => {
    // The analytics writes still use the stubbed `fetch`.
    await Promise.allSettled(leftToWaitUntil.splice(0));
    vi.unstubAllGlobals();
  });

  it("reads an answer that arrived while the event loop was blocked", async () => {
    const { reportError, reported } = recorder();

    const pending = checkRateLimit({
      key: "user_alice",
      limiter: {
        limit: async () =>
          await afterIo<RateLimitResult>({
            allowed: false,
            retryAfterSeconds: 30,
          }),
      },
      reportError,
      timeoutMs: 100,
    });

    blockEventLoop(300);

    await expect(pending).resolves.toStrictEqual({
      allowed: false,
      retryAfterSeconds: 30,
    });
    expect(reported).toStrictEqual([]);
  });

  it("waits again when another wait saw the stall its own timer barely felt", async () => {
    const { reportError, reported } = recorder();

    // Due at 100 ms, it fires 80 ms late and records the stall.
    const hung = checkRateLimit({
      key: "user_alice",
      limiter: { limit: async () => await Promise.race([]) },
      reportError,
      timeoutMs: 100,
    });

    // Due at 140 ms, it fires only 40 ms late, under the tolerance.
    const answered = checkRateLimit({
      key: "user_bob",
      limiter: {
        limit: async () =>
          await afterIo<RateLimitResult>({
            allowed: false,
            retryAfterSeconds: 30,
          }),
      },
      reportError,
      timeoutMs: 140,
    });

    blockEventLoop(180);

    await expect(answered).resolves.toStrictEqual({
      allowed: false,
      retryAfterSeconds: 30,
    });
    await expect(hung).resolves.toStrictEqual({ allowed: true });
    expect(reported.map(({ cause }) => cause)).toStrictEqual([
      new Error("Rate limiter timed out after 100 ms"),
    ]);
  });

  it("still times out a limiter that never answers", async () => {
    const { reportError, reported } = recorder();

    const pending = checkRateLimit({
      key: "user_alice",
      limiter: { limit: async () => await Promise.race([]) },
      reportError,
      timeoutMs: 100,
    });

    blockEventLoop(300);

    await expect(pending).resolves.toStrictEqual({ allowed: true });
    expect(reported).toHaveLength(1);
    expect(reported[0].cause).toStrictEqual(
      new Error("Rate limiter timed out after 100 ms")
    );
  });

  it("doesn't abort an Upstash call answered while the event loop was blocked", async () => {
    const { reportError, reported } = recorder();

    vi.stubGlobal("fetch", upstashDuringStall);

    const limiter = upstashRateLimiter({
      ...perMinute(10),
      prefix: "test:user",
      timeoutMs: 100,
      token: "token",
      url: "https://example.upstash.io",
    });

    const pending = checkRateLimit({
      key: "user_alice",
      limiter,
      reportError,
      timeoutMs: 100,
    });

    await expect(pending).resolves.toStrictEqual({ allowed: true });
    expect(reported).toStrictEqual([]);
  });
});
