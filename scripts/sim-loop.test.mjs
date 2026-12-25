/// <reference types="node" />

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  autofillSwitch,
  cloudBackendEnv,
  deleteUser,
  devClientUrl,
  findSimulator,
  freePort,
  isDevClient,
  localBundleUrl,
  pickDevClientBuild,
  pickSimulatorType,
  pinnedDevClientBuild,
  prewarmBundle,
  readState,
  seed,
  seedData,
  seedPlanBody,
  simulatorSessionPhase,
  simulatorUdids,
  testEmail,
  tunnelOrigin,
  warmUp,
  writeState,
} from "./sim-loop.mjs";

/** @type {string[]} */
const tempDirs = [];

/** @param {string} prefix Temporary directory name prefix. */
const tempDir = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);

  return dir;
};

after(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { force: true, recursive: true });
  }
});

const SIMCTL = {
  devices: {
    "com.apple.CoreSimulator.SimRuntime.iOS-26-0": [
      {
        isAvailable: false,
        name: "Fitme sim-loop broken",
        state: "Shutdown",
        udid: "OLD",
      },
    ],
    "com.apple.CoreSimulator.SimRuntime.iOS-27-2": [
      {
        isAvailable: true,
        name: "Fitme sim-loop fit-1",
        state: "Booted",
        udid: "AAA",
      },
      {
        isAvailable: true,
        name: "Fitme sim-loop fit-2",
        state: "Shutdown",
        udid: "BBB",
      },
    ],
  },
  runtimes: [
    {
      identifier: "com.apple.CoreSimulator.SimRuntime.iOS-26-0",
      isAvailable: true,
      platform: "iOS",
      supportedDeviceTypes: [
        {
          identifier: "type.iPhone-25-Pro",
          name: "iPhone 25 Pro",
          productFamily: "iPhone",
        },
      ],
      version: "26.0",
    },
    {
      identifier: "com.apple.CoreSimulator.SimRuntime.iOS-27-2",
      isAvailable: true,
      platform: "iOS",
      supportedDeviceTypes: [
        {
          identifier: "type.iPhone-17-Pro",
          name: "iPhone 17 Pro",
          productFamily: "iPhone",
        },
        {
          identifier: "type.iPhone-18-Pro",
          name: "iPhone 18 Pro",
          productFamily: "iPhone",
        },
        {
          identifier: "type.iPhone-18-Pro-Max",
          name: "iPhone 18 Pro Max",
          productFamily: "iPhone",
        },
        {
          identifier: "type.iPad-Pro",
          name: "iPad Pro",
          productFamily: "iPad",
        },
      ],
      version: "27.2",
    },
    {
      identifier: "com.apple.CoreSimulator.SimRuntime.watchOS-12-0",
      isAvailable: true,
      platform: "watchOS",
      supportedDeviceTypes: [],
      version: "30.0",
    },
  ],
};

void describe("simulators", () => {
  void test("finds the worktree's simulator by name, never an unavailable one", () => {
    assert.deepEqual(findSimulator(SIMCTL, "Fitme sim-loop fit-2"), {
      name: "Fitme sim-loop fit-2",
      state: "Shutdown",
      udid: "BBB",
    });
    assert.equal(findSimulator(SIMCTL, "Fitme sim-loop broken"), undefined);
    assert.equal(findSimulator({}, "Fitme sim-loop fit-1"), undefined);
    assert.deepEqual(simulatorUdids(SIMCTL), ["AAA", "BBB"]);
  });

  void test("picks the newest Pro iPhone of the newest iOS runtime", () => {
    assert.deepEqual(pickSimulatorType(SIMCTL), {
      deviceType: "type.iPhone-18-Pro",
      runtime: "com.apple.CoreSimulator.SimRuntime.iOS-27-2",
    });
    assert.equal(pickSimulatorType({ runtimes: [] }), undefined);
  });
});

void describe("isDevClient", () => {
  const app = (/** @type {string[]} */ entries) => {
    const dir = path.join(tempDir("fitme-app-"), "FitmeProject.app");
    fs.mkdirSync(dir);

    for (const entry of entries) {
      fs.mkdirSync(path.join(dir, entry));
    }

    return dir;
  };

  void test("a dev client has the dev launcher and no baked-in bundle", () => {
    assert.equal(isDevClient(app(["EXDevLauncher.bundle"])), true);
    assert.equal(
      isDevClient(app(["EXDevLauncher.bundle", "main.jsbundle"])),
      false
    );
    assert.equal(isDevClient(app(["main.jsbundle"])), false);
  });
});

void describe("state", () => {
  void test("writes values owner-only, merges them and drops emptied ones", () => {
    const file = path.join(tempDir("fitme-state-"), "nested/state.json");
    writeState(file, { api_port: "4000", api_pid: "12" });
    writeState(file, { api_pid: "", metro_port: "4001" });

    assert.deepEqual(Object.fromEntries(readState(file)), {
      api_port: "4000",
      metro_port: "4001",
    });
    assert.equal(fs.statSync(file).mode % 0o1000, 0o600);
  });

  void test("a missing or broken file reads as empty", () => {
    const dir = tempDir("fitme-state-");
    fs.writeFileSync(path.join(dir, "broken.json"), "{");

    assert.equal(readState(path.join(dir, "missing.json")).size, 0);
    assert.equal(readState(path.join(dir, "broken.json")).size, 0);
  });
});

void test("freePort answers a port that can be listened on", async () => {
  const port = await freePort();
  const server = net.createServer();
  await new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => resolve(undefined));
  });
  server.close();

  assert.ok(port > 0);
});

void test("testEmail is a +clerk_test address per worktree", () => {
  const email = testEmail("fit-844-one-script-to-s-4f5b20bfcc4ece94");

  assert.match(
    email,
    /^sim-loop-fit-844-one-script-to-s-4f5b20-[0-9a-f]{8}\+clerk_test@fitmeproject\.com$/u
  );
  assert.equal(testEmail("fit-844-one-script-to-s-4f5b20bfcc4ece94"), email);
  assert.match(
    testEmail("Main Checkout!"),
    /^sim-loop-main-checkout-[0-9a-f]{8}\+/u
  );
  assert.match(testEmail("---"), /^sim-loop-worktree-[0-9a-f]{8}\+/u);
  // Names sharing their first 30 characters still get their own User.
  assert.notEqual(
    testEmail("feature-workout-remove-set-swipe-row-a"),
    testEmail("feature-workout-remove-set-swipe-row-b")
  );
  // A Clerk address's local part stays under 64 characters.
  assert.ok(testEmail("x".repeat(200)).split("@")[0].length < 64);
});

void describe("seedPlanBody", () => {
  void test("splits the Exercises over two Routines, three sets each", () => {
    const body = seedPlanBody(["a", "b", "c"]);

    assert.equal(body.frequency, 2);
    assert.equal(body.activate, true);
    assert.deepEqual(
      body.routines.map((routine) =>
        routine.exercises.map((exercise) => exercise.exercise_slug)
      ),
      [["a", "b"], ["c"]]
    );
    assert.equal(body.routines[0]?.exercises[0]?.sets.length, 3);
  });

  void test("one Exercise is one Routine, none is an error", () => {
    assert.equal(seedPlanBody(["a"]).routines.length, 1);
    assert.throws(() => seedPlanBody([]), /no Exercise/u);
  });
});

/**
 * A fake Public API over one User's rows, answering like `/v1`.
 *
 * @param {{ profile?: boolean, plan?: boolean, finishedWorkouts?: number, open?: boolean }} [start] What the User already has.
 */
const fakeApi = (start = {}) => {
  /** @type {string[]} */
  const calls = [];
  const plan = { id: "plan", routines: [{ id: "r1" }, { id: "r2" }] };
  let hasProfile = start.profile ?? false;
  let hasPlan = start.plan ?? false;
  let finishedWorkouts = start.finishedWorkouts ?? 0;
  let hasOpenWorkout = start.open ?? false;
  /** @type {unknown} */
  let createdPlan;

  /**
   * @param {string} method The HTTP method.
   * @param {string} route The route.
   * @param {unknown} [body] The body.
   * @returns {Promise<unknown>} The answer's body.
   */
  const call = (method, route, body) => {
    calls.push(`${method} ${route}`);

    switch (`${method} ${route}`) {
      case "GET /v1/profile": {
        return { data: hasProfile ? {} : null };
      }

      case "PUT /v1/profile": {
        hasProfile = true;

        return { data: {} };
      }

      case "GET /v1/plans/active": {
        return { data: hasPlan ? plan : null };
      }

      case "GET /v1/exercises?limit=6": {
        return { data: [{ slug: "a" }, { slug: "b" }] };
      }

      case "POST /v1/plans": {
        hasPlan = true;
        createdPlan = body;

        return { data: plan };
      }

      case "GET /v1/workouts?status=in_progress&limit=1": {
        return { data: hasOpenWorkout ? [{ id: "open" }] : [] };
      }

      case "GET /v1/workouts/open": {
        hasOpenWorkout = false;

        return {
          data: {
            exercises: [
              {
                sets: [
                  { id: "s1", reps_recommended: 8, weight_recommended: 40 },
                ],
              },
            ],
            id: "w1",
          },
        };
      }

      case "GET /v1/workouts?status=finished&limit=1": {
        return { total: finishedWorkouts };
      }

      case "POST /v1/workouts": {
        assert.deepEqual(body, { routine_id: "r1" });

        return {
          data: {
            exercises: [
              {
                sets: [
                  { id: "s1", reps_recommended: 8, weight_recommended: 40 },
                ],
              },
              {
                sets: [
                  { id: "s2", reps_recommended: 10, weight_recommended: 0 },
                ],
              },
            ],
            id: "w1",
          },
        };
      }

      case "PATCH /v1/workout-sets/s1": {
        assert.deepEqual(body, { reps_completed: 8, weight_completed: 40 });

        return {};
      }

      case "PATCH /v1/workout-sets/s2": {
        return {};
      }

      case "POST /v1/workouts/w1/finish": {
        finishedWorkouts += 1;

        return {};
      }

      default: {
        throw new Error(`unexpected ${method} ${route}`);
      }
    }
  };

  return { call, calls, createdPlan: () => createdPlan };
};

void describe("seedData", () => {
  void test("seeds a Profile, a Plan and a finished Workout for a new User", async () => {
    const api = fakeApi();

    assert.deepEqual(await seedData(api.call), ["Profile", "Plan", "Workout"]);
    assert.ok(api.calls.includes("PATCH /v1/workout-sets/s2"));
    assert.equal(api.calls.at(-1), "POST /v1/workouts/w1/finish");
  });

  void test("a rerun writes nothing", async () => {
    const api = fakeApi();
    await seedData(api.call);
    const writes = api.calls.length;

    assert.deepEqual(await seedData(api.call), []);
    assert.ok(
      api.calls.slice(writes).every((call) => call.startsWith("GET ")),
      api.calls.slice(writes).join(", ")
    );
  });

  void test("finishes a Workout left open rather than starting another", async () => {
    const api = fakeApi({ open: true, plan: true, profile: true });

    assert.deepEqual(await seedData(api.call), ["Workout"]);
    assert.ok(!api.calls.includes("POST /v1/workouts"));
    assert.equal(api.calls.at(-1), "POST /v1/workouts/w1/finish");
  });

  void test("leaves what the User already has alone", async () => {
    const api = fakeApi({ finishedWorkouts: 3, plan: true, profile: true });

    assert.deepEqual(await seedData(api.call), []);
  });
});

/**
 * A fake Clerk Backend API and Public API behind one fetch.
 *
 * @param {{ existingUserId?: string, coldReads?: number }} [options] A User
 *   Clerk already has at the address, and how many of the first Public API
 *   reads time out (a cold database pooler).
 */
const fakeFetch = (options = {}) => {
  /** @type {{ method: string, url: string, body: unknown, auth: string }[]} */
  const requests = [];
  const users = new Set(options.existingUserId ? [options.existingUserId] : []);
  let coldReads = options.coldReads ?? 0;

  /** @type {(url: string, init?: RequestInit) => Promise<Response>} */
  const fetchFn = async (url, init = {}) => {
    await Promise.resolve();
    const method = init.method ?? "GET";

    const body =
      typeof init.body === "string" ? JSON.parse(init.body) : undefined;

    const auth = new Headers(init.headers).get("Authorization") ?? "";
    requests.push({ auth, body, method, url });

    const json = (/** @type {number} */ status, /** @type {unknown} */ data) =>
      Response.json(data, { status });

    const route = url.replace("https://api.clerk.com/v1", "clerk:");

    if (route.startsWith("clerk:/users?email_address=")) {
      return json(
        200,
        [...users].map((id) => ({ id }))
      );
    }

    if (method === "POST" && route === "clerk:/users") {
      users.add("user_new");

      return json(200, { id: "user_new" });
    }

    if (route.startsWith("clerk:/users/")) {
      const id = route.slice("clerk:/users/".length);

      if (!users.has(id)) {
        return json(404, { errors: [] });
      }

      if (method === "DELETE") {
        users.delete(id);
      }

      return json(200, { id });
    }

    if (route === "clerk:/sessions") {
      return json(200, { id: "sess_1" });
    }

    if (route === "clerk:/sessions/sess_1/tokens") {
      return json(200, { jwt: "jwt" });
    }

    if (route === "clerk:/sessions/sess_1/revoke") {
      return json(200, {});
    }

    // The Public API: the User has everything already.
    if (url.startsWith("http://api/") && coldReads > 0) {
      coldReads -= 1;

      // What AbortSignal.timeout rejects with once the read takes too long.
      throw new DOMException(
        "The operation was aborted due to timeout",
        "TimeoutError"
      );
    }

    if (url.endsWith("/v1/profile")) {
      return json(200, { data: {} });
    }

    if (url.endsWith("/v1/plans/active")) {
      return json(200, { data: { routines: [] } });
    }

    if (url.endsWith("/v1/workouts?status=finished&limit=1")) {
      return json(200, { total: 1 });
    }

    return json(500, { error: `unexpected ${method} ${url}` });
  };

  return { fetchFn, requests };
};

void describe("seed", () => {
  void test("refuses anything but a development key", async () => {
    const stateFile = path.join(tempDir("fitme-seed-"), "state.json");
    const { fetchFn, requests } = fakeFetch();
    const options = { apiUrl: "http://api", email: "e", fetchFn, stateFile };

    await assert.rejects(
      seed({ ...options, secretKey: undefined }),
      /missing/u
    );
    await assert.rejects(
      seed({ ...options, secretKey: "sk_live_x" }),
      /development key/u
    );
    assert.equal(requests.length, 0);
  });

  void test("creates the User once, then reuses it with the same password", async () => {
    const stateFile = path.join(tempDir("fitme-seed-"), "state.json");
    const { fetchFn, requests } = fakeFetch();

    const options = {
      apiUrl: "http://api",
      email: "sim-loop-x+clerk_test@fitmeproject.com",
      fetchFn,
      secretKey: "sk_test_x",
      stateFile,
    };

    const first = await seed(options);

    assert.equal(first.createdUser, true);

    const created = requests.find(
      (r) => r.method === "POST" && r.url.endsWith("/users")
    );

    assert.equal(field(created?.body, "bypass_client_trust"), true);
    const password = readState(stateFile).get("password");
    assert.ok(password);

    const second = await seed(options);

    assert.equal(second.createdUser, false);
    assert.equal(readState(stateFile).get("password"), password);
    assert.equal(readState(stateFile).get("userId"), "user_new");
    assert.ok(
      requests.some(
        (r) => r.url === "http://api/v1/profile" && r.auth === "Bearer jwt"
      )
    );
    assert.ok(requests.some((r) => r.url.endsWith("/sessions/sess_1/revoke")));
  });

  void test("adopts a User Clerk already has at the address", async () => {
    const stateFile = path.join(tempDir("fitme-seed-"), "state.json");
    const { fetchFn } = fakeFetch({ existingUserId: "user_old" });

    const result = await seed({
      apiUrl: "http://api",
      email: "e",
      fetchFn,
      secretKey: "sk_test_x",
      stateFile,
    });

    assert.equal(result.createdUser, false);
    assert.equal(readState(stateFile).get("userId"), "user_old");
  });

  void test("waits out a cold database pooler before seeding", async () => {
    const stateFile = path.join(tempDir("fitme-seed-"), "state.json");
    const { fetchFn, requests } = fakeFetch({ coldReads: 2 });

    const result = await seed({
      apiUrl: "http://api",
      email: "e",
      fetchFn,
      secretKey: "sk_test_x",
      stateFile,
      warmUp: { wait: async () => {} },
    });

    assert.deepEqual(result.seeded, []);
    // Two cold reads, the one that answered, then the seed's own.
    assert.equal(
      requests.filter((r) => r.url === "http://api/v1/profile").length,
      4
    );
  });

  void test("deleteUser deletes it and forgets it", async () => {
    const stateFile = path.join(tempDir("fitme-seed-"), "state.json");
    const { fetchFn } = fakeFetch({ existingUserId: "user_old" });
    writeState(stateFile, { password: "p", userId: "user_old" });

    assert.equal(
      await deleteUser({ fetchFn, secretKey: "sk_test_x", stateFile }),
      true
    );
    assert.equal(readState(stateFile).size, 0);
    assert.equal(
      await deleteUser({ fetchFn, secretKey: "sk_test_x", stateFile }),
      false
    );
  });
});

/** A clock the warm-up's reads and pauses move forward. */
const fakeClock = () => {
  let time = 0;

  return {
    advance: (/** @type {number} */ ms) => {
      time += ms;
    },
    now: () => time,
    wait: async (/** @type {number} */ ms) => {
      await Promise.resolve();
      time += ms;
    },
  };
};

const timedOut = () =>
  new DOMException("The operation was aborted due to timeout", "TimeoutError");

void describe("warmUp", () => {
  void test("gives a slow first read the whole budget", async () => {
    const clock = fakeClock();
    /** @type {number[]} */
    const timeouts = [];

    await warmUp(
      async (timeoutMs) => {
        await Promise.resolve();
        timeouts.push(timeoutMs);
        clock.advance(47_000);

        return { data: { data: null }, status: 200 };
      },
      { budgetMs: 90_000, now: clock.now, wait: clock.wait }
    );

    assert.deepEqual(timeouts, [90_000]);
  });

  void test("tries a failed or failing read again with what's left", async () => {
    const clock = fakeClock();
    /** @type {number[]} */
    const timeouts = [];
    const answers = [new TypeError("fetch failed"), { data: "", status: 502 }];

    await warmUp(
      async (timeoutMs) => {
        await Promise.resolve();
        timeouts.push(timeoutMs);
        clock.advance(30_000);
        const answer = answers.shift();

        if (answer instanceof Error) {
          throw answer;
        }

        return answer ?? { data: {}, status: 200 };
      },
      { budgetMs: 90_000, now: clock.now, wait: clock.wait }
    );

    // 30 s each try, with a 1 s pause after each failure.
    assert.deepEqual(timeouts, [90_000, 59_000, 28_000]);
  });

  void test("a stack that never answers fails clearly once the budget is spent", async () => {
    const clock = fakeClock();
    let reads = 0;

    await assert.rejects(
      warmUp(
        async (timeoutMs) => {
          await Promise.resolve();
          reads += 1;
          clock.advance(timeoutMs);
          throw timedOut();
        },
        { budgetMs: 90_000, now: clock.now, wait: clock.wait }
      ),
      /didn't answer a signed-in read within 90 s \(last try: The operation was aborted due to timeout\)/u
    );
    assert.equal(reads, 1);
    assert.equal(clock.now(), 90_000);
  });

  void test("a refused read stops at once", async () => {
    const clock = fakeClock();
    let reads = 0;

    await assert.rejects(
      warmUp(
        async () => {
          await Promise.resolve();
          reads += 1;

          return { data: { error: { code: "unauthorized" } }, status: 401 };
        },
        { budgetMs: 90_000, now: clock.now, wait: clock.wait }
      ),
      /GET \/v1\/profile answered 401/u
    );
    assert.equal(reads, 1);
  });
});

/**
 * @param {unknown} value An object.
 * @param {string} key A property.
 * @returns {unknown} Its value.
 */
function field(value, key) {
  return value instanceof Object
    ? new Map(Object.entries(value)).get(key)
    : undefined;
}

void describe("the cloud loop", () => {
  void test("proxies the API and the backends on localhost, and leaves the rest", () => {
    assert.deepEqual(
      cloudBackendEnv(
        {
          EXPO_PUBLIC_API_URL: "http://localhost:3003",
          EXPO_PUBLIC_ARNOLD_URL: "http://localhost:3005",
        },
        "52811"
      ),
      {
        EXPO_PUBLIC_API_URL: "/__backend/api",
        EXPO_PUBLIC_ARNOLD_URL: "/__backend/arnold",
        FITME_BACKEND_PROXY:
          "api=http://127.0.0.1:52811,arnold=http://localhost:3005",
      }
    );
  });

  void test("keeps a backend's path", () => {
    assert.deepEqual(
      cloudBackendEnv(
        { EXPO_PUBLIC_ARNOLD_URL: "http://127.0.0.1:3005/v1/" },
        "4000"
      ),
      {
        EXPO_PUBLIC_API_URL: "/__backend/api",
        EXPO_PUBLIC_ARNOLD_URL: "/__backend/arnold/v1",
        FITME_BACKEND_PROXY:
          "api=http://127.0.0.1:4000,arnold=http://127.0.0.1:3005",
      }
    );
  });

  void test("skips a backend that's not a URL, or not on this machine", () => {
    for (const url of ["not a url", "https://arnold.fitmeproject.com"]) {
      assert.deepEqual(
        cloudBackendEnv({ EXPO_PUBLIC_ARNOLD_URL: url }, "4000"),
        {
          EXPO_PUBLIC_API_URL: "/__backend/api",
          FITME_BACKEND_PROXY: "api=http://127.0.0.1:4000",
        }
      );
    }
  });

  void test("reads the tunnel's origin off the manifest, never a LAN URL", () => {
    assert.equal(
      tunnelOrigin({
        launchAsset: {
          url: "https://abc.on.expo.app/node_modules/expo-router/entry.bundle?platform=ios",
        },
      }),
      "https://abc.on.expo.app"
    );
    assert.equal(
      tunnelOrigin({
        launchAsset: { url: "http://192.168.1.5:8081/entry.bundle" },
      }),
      undefined
    );
    assert.equal(tunnelOrigin({}), undefined);
  });

  void test("asks Metro here for the tunnel's bundle, its query kept", () => {
    assert.equal(
      localBundleUrl(
        {
          launchAsset: {
            url: "https://abc.on.expo.app/node_modules/expo-router/entry.bundle?platform=ios&dev=true&transform.engine=hermes",
          },
        },
        "4100"
      ),
      "http://127.0.0.1:4100/node_modules/expo-router/entry.bundle?platform=ios&dev=true&transform.engine=hermes"
    );
    assert.equal(localBundleUrl({}, "4100"), undefined);
    assert.equal(
      localBundleUrl({ launchAsset: { url: "not a url" } }, "4100"),
      undefined
    );
  });

  void test("prewarms the bundle the manifest names, read to its end", async () => {
    /** @type {{ url: string, headers: unknown }[]} */
    const calls = [];

    /** @type {(url: string, init?: RequestInit) => Promise<Response>} */
    const fetchFn = async (url, init) => {
      await Promise.resolve();
      calls.push({ headers: init?.headers, url });

      if (url === "http://127.0.0.1:4100/") {
        return Response.json({
          launchAsset: {
            url: "https://abc.on.expo.app/entry.bundle?platform=ios",
          },
        });
      }

      return new Response("x".repeat(2048));
    };

    assert.equal(await prewarmBundle("4100", 1000, fetchFn), 2048);
    assert.deepEqual(
      calls.map(({ url }) => url),
      [
        "http://127.0.0.1:4100/",
        "http://127.0.0.1:4100/entry.bundle?platform=ios",
      ]
    );
    assert.deepEqual(calls[0]?.headers, {
      accept: "application/expo+json",
      "expo-platform": "ios",
    });
  });

  void test("a bundle Metro can't build fails the prewarm", async () => {
    /** @type {(url: string) => Promise<Response>} */
    const failing = (url) =>
      Promise.resolve(
        url.endsWith("/")
          ? Response.json({ launchAsset: { url: "https://a.on.expo.app/b" } })
          : new Response("SyntaxError", { status: 500 })
      );

    /** @type {() => Promise<Response>} */
    const noBundle = () => Promise.resolve(Response.json({}));

    await assert.rejects(prewarmBundle("4100", 1000, failing), /500/u);
    await assert.rejects(prewarmBundle("4100", 1000, noBundle), /no bundle/u);
  });

  void test("finds Settings' AutoFill switch while it's on", () => {
    const row = {
      checked: true,
      identifier: "AutoFillToggle",
      index: 5,
      kind: "switch",
      ref: "e6",
    };

    const toggle = {
      checked: true,
      index: 6,
      kind: "switch",
      parentIndex: 5,
      ref: "e7",
    };

    const other = { index: 7, kind: "switch", parentIndex: 4, ref: "e8" };
    const snapshot = (/** @type {unknown[]} */ nodes) => ({ data: { nodes } });

    assert.equal(autofillSwitch(snapshot([row, other, toggle])), "@e7");
    // No switch of its own: the row itself.
    assert.equal(autofillSwitch(snapshot([row])), "@e6");
    assert.equal(
      autofillSwitch(snapshot([{ ...row, checked: false }, toggle])),
      "off"
    );
    assert.equal(autofillSwitch(snapshot([other])), "absent");
    assert.equal(autofillSwitch({}), "absent");
  });

  void test("picks the newest live simulator dev client of the fingerprint", () => {
    const now = Date.parse("2026-11-30T00:00:00Z");

    const build = (
      /** @type {string} */ id,
      /** @type {Record<string, unknown>} */ overrides = {}
    ) => ({
      artifacts: { buildUrl: `https://expo.dev/artifacts/eas/${id}.tar.gz` },
      createdAt: "2026-11-20T00:00:00Z",
      expirationDate: "2026-12-20T00:00:00Z",
      fingerprint: { hash: "abc" },
      id,
      isForIosSimulator: true,
      status: "FINISHED",
      ...overrides,
    });

    assert.deepEqual(
      pickDevClientBuild(
        [
          build("old", { createdAt: "2026-11-10T00:00:00Z" }),
          build("newest", { createdAt: "2026-11-25T00:00:00Z" }),
          build("other", {
            createdAt: "2026-11-29T00:00:00Z",
            fingerprint: { hash: "def" },
          }),
          build("expired", {
            createdAt: "2026-11-28T00:00:00Z",
            expirationDate: "2026-11-29T00:00:00Z",
          }),
          build("device", {
            createdAt: "2026-11-27T00:00:00Z",
            isForIosSimulator: false,
          }),
        ],
        "abc",
        now
      ),
      { id: "newest", url: "https://expo.dev/artifacts/eas/newest.tar.gz" }
    );
    assert.equal(pickDevClientBuild([build("x")], "zzz", now), undefined);
    assert.equal(pickDevClientBuild({}, "abc", now), undefined);
  });

  void test("checks a pinned dev client build and reads its fingerprint", () => {
    const now = Date.parse("2026-11-30T00:00:00Z");

    const build = {
      artifacts: { buildUrl: "https://expo.dev/artifacts/eas/pinned.tar.gz" },
      expirationDate: "2026-12-20T00:00:00Z",
      fingerprint: { hash: "abc" },
      id: "pinned",
      isForIosSimulator: true,
      status: "FINISHED",
    };

    assert.deepEqual(pinnedDevClientBuild(build, "pinned", now), {
      fingerprint: "abc",
    });
    // A build with no recorded fingerprint is still usable.
    assert.deepEqual(
      pinnedDevClientBuild({ ...build, fingerprint: null }, "pinned", now),
      { fingerprint: "" }
    );
    assert.match(
      pinnedDevClientBuild(build, "another", now).problem ?? "",
      /isn't the build another/u
    );
    assert.match(
      pinnedDevClientBuild({ ...build, status: "ERRORED" }, "pinned", now)
        .problem ?? "",
      /hasn't finished \(ERRORED\)/u
    );
    assert.match(
      pinnedDevClientBuild(
        { ...build, isForIosSimulator: false },
        "pinned",
        now
      ).problem ?? "",
      /isn't an iOS simulator build/u
    );
    assert.match(
      pinnedDevClientBuild(
        { ...build, expirationDate: "2026-11-29T00:00:00Z" },
        "pinned",
        now
      ).problem ?? "",
      /has expired/u
    );
    assert.match(
      pinnedDevClientBuild({ ...build, artifacts: {} }, "pinned", now)
        .problem ?? "",
      /has no artifact/u
    );
    assert.match(
      pinnedDevClientBuild({}, "pinned", now).problem ?? "",
      /isn't the build pinned/u
    );
  });

  void test("a session is live once it runs with its connection", () => {
    assert.equal(
      simulatorSessionPhase({ remoteConfig: {}, status: "IN_PROGRESS" }),
      "live"
    );
    assert.equal(simulatorSessionPhase({ status: "IN_PROGRESS" }), "starting");
    assert.equal(simulatorSessionPhase({ status: "NEW" }), "starting");
    assert.equal(simulatorSessionPhase({ status: "STOPPED" }), "ended");
    assert.equal(simulatorSessionPhase(undefined), "ended");
  });

  void test("the dev client link opens the tunnel", () => {
    assert.equal(
      devClientUrl("fitme", "https://abc.on.expo.app"),
      "fitme://expo-development-client/?url=https%3A%2F%2Fabc.on.expo.app"
    );
  });
});

// The shell script itself: its dry run prints every command that would start,
// build, boot or call out, and must never reach one. Run under macOS's
// /bin/bash 3.2 where there is one, in a throwaway repository, with tripwires on
// PATH for every external command it may run.
const SCRIPTS = ["sim-loop.sh", "sim-loop.mjs", "mobile-types.mjs"];

const TRIPWIRES = [
  "xcrun",
  "xcodebuild",
  "pod",
  "infisical",
  "pnpm",
  "expo",
  "npx",
];

const dryRunRepo = () => {
  const root = tempDir("fitme-sim-loop-");
  fs.mkdirSync(path.join(root, "scripts"));
  fs.mkdirSync(path.join(root, "apps/mobile"), { recursive: true });

  for (const name of SCRIPTS) {
    fs.copyFileSync(
      fileURLToPath(new URL(name, import.meta.url)),
      path.join(root, "scripts", name)
    );
  }

  execFileSync("git", ["init", "-q"], { cwd: root });

  const bin = tempDir("fitme-tripwires-");
  const log = path.join(bin, "calls.log");

  for (const name of TRIPWIRES) {
    const file = path.join(bin, name);
    fs.writeFileSync(
      file,
      `#!/bin/sh\necho "${name} $*" >> "${log}"\nexit 97\n`
    );
    fs.chmodSync(file, 0o755);
  }

  return { bin, log, root };
};

const bash = fs.existsSync("/bin/bash") ? "/bin/bash" : "bash";

/**
 * @param {ReturnType<typeof dryRunRepo>} repo The throwaway repository.
 * @param {string[]} args The script's arguments.
 */
const runDry = (repo, args) =>
  spawnSync(bash, [path.join(repo.root, "scripts/sim-loop.sh"), ...args], {
    cwd: repo.root,
    encoding: "utf-8",
    env: {
      ...process.env,
      FITME_SIM_LOOP_DRY_RUN: "1",
      PATH: `${repo.bin}:${process.env.PATH ?? ""}`,
    },
  });

void describe("sim-loop.sh agent-device pin", () => {
  // @latest let agent-device 0.22 break the loop (it dropped a flag), so the
  // session's daemon and the client that drives it run one exact version.
  const script = fs.readFileSync(
    fileURLToPath(new URL("sim-loop.sh", import.meta.url)),
    "utf-8"
  );

  void test("names one exact version", () => {
    assert.match(script, /^readonly AGENT_DEVICE_VERSION=\d+\.\d+\.\d+$/mu);
  });

  void test("every agent-device run and session goes through it", () => {
    assert.doesNotMatch(
      script,
      /agent-device@(?!\$AGENT_DEVICE_VERSION\b|\$\{AGENT_DEVICE_VERSION\})/u
    );
    assert.doesNotMatch(script, /npx (?:--yes )?agent-device(?!@)/u);
    assert.match(script, /--package-version "\$AGENT_DEVICE_VERSION"/u);
  });
});

void describe("sim-loop.sh cloud session reuse", () => {
  // A live session runs the build it was started with, so one started on
  // another build (a --dev-client pin, or a newer match) is never reused.
  const script = fs.readFileSync(
    fileURLToPath(new URL("sim-loop.sh", import.meta.url)),
    "utf-8"
  );

  void test("records the session's build and reuses it only for that build", () => {
    assert.match(
      script,
      /set_state cloud_session_id="\$id" cloud_session_tunnel="\$metro_tunnel" \\\n\s+cloud_session_build="\$dev_build_id"/u
    );
    assert.match(
      script,
      /"\$\(get cloud_session_build\)" == "\$dev_build_id" &&\n\s+"\$\(cloud_session_phase "\$id"\)" == live/u
    );
    assert.match(
      script,
      /set_state cloud_session_id= cloud_session_tunnel= cloud_session_build=/u
    );
  });
});

// The real sign-in, run on its own over a stand-in for agent-device: the app
// is on one screen at a time, and only what that screen shows can be waited
// for, pressed or filled in.
const FAKE_DEVICE = String.raw`
set -euo pipefail
get() { case "$1" in email) echo sim@example.com ;; password) echo pw ;; esac; }
say() { echo "sim-loop: $*"; }
die() { echo "sim-loop: $*" >&2; exit 1; }
node() { echo "fitme://dev-client"; }
shown() {
  case "$(cat "$cache/screen")" in
    old-welcome) echo login-here-link ;;
    new-welcome) echo get-started-button already-registered-button ;;
    login) echo login-email-input login-password-input ;;
    home) echo home-screen ;;
  esac
}
on_screen() {
  local id
  for id in $(shown); do
    [[ "$1" != *"id=\"$id\""* ]] || return 0
  done
  return 1
}
ad() {
  echo "$*" >>"$cache/calls"
  case "$1 $2" in
    "open "*) [[ "$*" != *--relaunch* ]] || echo "$relaunched" >"$cache/screen" ;;
    "is exists") on_screen "$3" ;;
    "wait "* | "fill "*) on_screen "$2" ;;
    "press "*)
      on_screen "$2" || return 1
      echo login >"$cache/screen"
      ;;
    "keyboard enter") echo home >"$cache/screen" ;;
  esac
}
ad_quiet() { ad "$@"; }
dry_run="" session_started=1 metro_tunnel=https://tunnel helper=sim-loop.mjs
BUNDLE_ID=app SCHEME=fitme APP_LOAD_MS=2 REUSED_APP_MS=1 SIGN_IN_MS=3
DEV_MENU_ARGS=(-menu 0)
`;

/**
 * Runs the script's own `sign_in_cloud` with the app on a screen.
 *
 * @param {string} screen The screen the app is on.
 * @param {string} [relaunched] The screen a relaunch opens on.
 */
const signInFrom = (screen, relaunched = screen) => {
  const script = fs.readFileSync(
    fileURLToPath(new URL("sim-loop.sh", import.meta.url)),
    "utf-8"
  );

  const signIn = /^sign_in_cloud\(\) \{\n[\s\S]*?^\}$/mu.exec(script)?.[0];
  assert.ok(signIn, "no sign_in_cloud in sim-loop.sh");

  const cache = tempDir("fitme-sign-in-");
  fs.writeFileSync(path.join(cache, "screen"), screen);

  const result = spawnSync(
    bash,
    ["-c", `${FAKE_DEVICE}\n${signIn}\nsign_in_cloud`],
    { encoding: "utf-8", env: { ...process.env, cache, relaunched } }
  );

  const calls = fs
    .readFileSync(path.join(cache, "calls"), "utf-8")
    .trim()
    .split("\n");

  return {
    calls,
    presses: calls.filter((call) => call.startsWith("press ")),
    result,
    screen: fs.readFileSync(path.join(cache, "screen"), "utf-8").trim(),
  };
};

void describe("sim-loop.sh cloud sign-in", () => {
  for (const [welcome, button] of [
    ["old-welcome", "login-here-link"],
    ["new-welcome", "already-registered-button"],
  ]) {
    void test(`signs in from the ${welcome} screen, with no relaunch`, () => {
      const { calls, presses, result, screen } = signInFrom(welcome);

      assert.equal(result.status, 0, result.stderr);
      assert.equal(screen, "home");
      assert.deepEqual(presses, [`press id="${button}" --settle`]);
      assert.ok(calls.includes('fill id="login-email-input" sim@example.com'));
      assert.ok(!calls.some((call) => call.includes("--relaunch")));
      assert.match(result.stdout, /signed in, on the Workout tab/u);
    });
  }

  void test("fills in a login form already open", () => {
    const { presses, result, screen } = signInFrom("login");

    assert.equal(result.status, 0, result.stderr);
    assert.equal(screen, "home");
    assert.deepEqual(presses, []);
  });

  void test("leaves a session that's already signed in alone", () => {
    const { calls, result } = signInFrom("home");

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /already signed in/u);
    assert.ok(!calls.some((call) => /^(?:press|fill|keyboard) /u.test(call)));
  });

  void test("relaunches an app left on another screen, then signs in", () => {
    const { calls, result, screen } = signInFrom("elsewhere", "new-welcome");

    assert.equal(result.status, 0, result.stderr);
    assert.equal(screen, "home");
    assert.equal(calls.filter((call) => call.includes("--relaunch")).length, 1);
  });

  void test("says no screen it knows showed up, and names both logs", () => {
    const { result } = signInFrom("elsewhere");

    assert.equal(result.status, 1);
    assert.match(result.stderr, /didn't reach a screen this script knows/u);
    assert.match(result.stderr, /device\.log/u);
    assert.match(result.stderr, /metro\.log/u);
    assert.doesNotMatch(result.stderr, /didn't load its bundle/u);
  });
});

void describe("sim-loop.sh locale", () => {
  // CocoaPods refuses to run without a UTF-8 locale, and an agent's shell often
  // starts with LANG unset (FIT-1237).
  const script = fs.readFileSync(
    fileURLToPath(new URL("sim-loop.sh", import.meta.url)),
    "utf-8"
  );

  const firstPodInstall = script.indexOf("pod install\n");

  for (const variable of ["LANG", "LC_ALL"]) {
    void test(`exports a UTF-8 ${variable} before pod install, keeping one already set`, () => {
      const line = `export ${variable}="\${${variable}:-en_US.UTF-8}"`;
      const at = script.indexOf(`\n${line}\n`);

      assert.notEqual(at, -1, `missing: ${line}`);
      assert.ok(firstPodInstall > at, `${line} comes after pod install`);
    });
  }
});

void describe("sim-loop.sh dry run", () => {
  void test("up prints the whole loop and runs none of it", () => {
    const repo = dryRunRepo();
    const result = runDry(repo, ["up"]);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.existsSync(repo.log), false, "a tripwire ran");
    const output = `${result.stdout}${result.stderr}`;
    assert.match(
      output,
      /with-dev-env\.sh Api -- env PORT=\d+ pnpm --filter @fitme\/api dev/u
    );
    assert.match(
      output,
      /EXPO_PUBLIC_API_URL=http:\/\/localhost:\d+ pnpm --filter @fitme\/mobile exec expo start --dev-client --port \d+/u
    );
    assert.match(output, /xcrun simctl create/u);
    // From apps/mobile/ios, so the Podfile's autolinking command sees the app
    // (its react-native), not the repo root.
    assert.match(output, /\+ \(cd \S+\/apps\/mobile\/ios && pod install\)/u);
    assert.doesNotMatch(output, /--project-directory/u);
    assert.match(output, /xcodebuild .*CODE_SIGN_IDENTITY=-/u);
    assert.match(output, /with-dev-env\.sh Mcp -- node .*sim-loop\.mjs seed/u);
    assert.match(output, /open com\.fitmeproject\.ios --metro-port \d+/u);
    assert.doesNotMatch(output, /PORT=3003|localhost:3003/u);
    // A dry run records nothing.
    assert.equal(
      fs.existsSync(
        path.join(repo.root, "node_modules/.cache/sim-loop/state.json")
      ),
      false
    );
    // It still writes the gitignored typecheck inputs.
    assert.ok(
      fs.existsSync(path.join(repo.root, "apps/mobile/uniwind-types.d.ts"))
    );
  });

  void test("up --cloud prints the cloud loop and runs none of it", () => {
    const repo = dryRunRepo();
    const result = runDry(repo, ["up", "--cloud"]);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.existsSync(repo.log), false, "a tripwire ran");
    const output = `${result.stdout}${result.stderr}`;
    assert.match(
      output,
      /with-dev-env\.sh Api -- env PORT=\d+ pnpm --filter @fitme\/api dev/u
    );
    assert.match(
      output,
      /eas_cli fingerprint:generate -p ios -e development-simulator --json/u
    );
    assert.match(
      output,
      /with-dev-env\.sh Mobile -- node .*sim-loop\.mjs with-backend-env \d+ env EXPO_UNSTABLE_TUNNEL_V2=1 pnpm --filter @fitme\/mobile exec expo start --dev-client --tunnel --port \d+/u
    );
    assert.match(
      output,
      /eas_cli simulator:start --platform ios --type agent-device --package-version \d+\.\d+\.\d+ --build-id <build id> .*--open-url fitme:\/\/expo-development-client\/\?url=https%3A%2F%2F%3Ctunnel%3E\.on\.expo\.app .*--max-idle-time-minutes 30/u
    );
    assert.match(output, /with-dev-env\.sh Mcp -- node .*sim-loop\.mjs seed/u);

    // The bundle is built here, and the User seeded, before the session
    // (which bills, and opens the app once) starts; then the loop turns
    // AutoFill off on the new simulator and signs the User in.
    const order = [
      /sim-loop\.mjs prewarm \d+ \d+/u,
      /sim-loop\.mjs seed /u,
      /eas_cli simulator:start /u,
      /\+ ad open com\.apple\.Preferences --platform ios/u,
      /\+ ad open com\.fitmeproject\.ios --platform ios/u,
      /\+ ad press id="login-here-link"/u,
      /\+ ad fill id="login-email-input" .*--platform ios/u,
      /\+ ad fill id="login-password-input" --text-stdin --platform ios/u,
      /\+ ad keyboard enter --platform ios/u,
      /\+ ad wait id="home-screen" \d+ --platform ios/u,
    ].map((step) => {
      const at = output.search(step);
      assert.notEqual(at, -1, `missing ${step}`);

      return at;
    });

    assert.deepEqual(
      order,
      order.toSorted((a, b) => a - b)
    );
    // Taps by test id, never by text.
    assert.doesNotMatch(output, /\+ ad press label="Log In"/u);
    // agent-device 0.22 refuses `open --foreground`: an open of an app makes
    // it the foreground target by itself.
    assert.doesNotMatch(output, /--foreground/u);
    assert.doesNotMatch(output, /xcrun|xcodebuild/u);
    assert.doesNotMatch(output, /PORT=3003|localhost:3003/u);
    assert.equal(
      fs.existsSync(
        path.join(repo.root, "node_modules/.cache/sim-loop/state.json")
      ),
      false
    );
  });

  void test("up --cloud --dev-client uses that build without matching fingerprints", () => {
    const repo = dryRunRepo();
    const result = runDry(repo, ["up", "--cloud", "--dev-client", "build-123"]);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.existsSync(repo.log), false, "a tripwire ran");
    const output = `${result.stdout}${result.stderr}`;
    assert.match(output, /eas_cli build:view build-123 --json/u);
    // Its fingerprint is still worked out, to say how it differs.
    assert.match(
      output,
      /eas_cli fingerprint:generate -p ios -e development-simulator --json/u
    );
    assert.doesNotMatch(output, /eas_cli build:list /u);
    assert.doesNotMatch(output, /eas_cli build --platform/u);
    assert.match(output, /pinned with --dev-client/u);
    assert.match(
      output,
      /eas_cli simulator:start --platform ios --type agent-device --package-version \d+\.\d+\.\d+ --build-id build-123 /u
    );
  });

  void test("--dev-client takes a build id, with --cloud and without --build", () => {
    for (const args of [
      ["up", "--cloud", "--dev-client"],
      ["up", "--cloud", "--dev-client", "--build"],
      ["up", "--dev-client", "build-123"],
      ["up", "--cloud", "--build", "--dev-client", "build-123"],
    ]) {
      const repo = dryRunRepo();
      const result = runDry(repo, args);

      assert.equal(result.status, 2, `${args.join(" ")}: ${result.stderr}`);
      assert.match(result.stderr, /--dev-client/u, args.join(" "));
      assert.match(result.stderr, /Usage:/u, args.join(" "));
      assert.equal(fs.existsSync(repo.log), false, "a tripwire ran");
    }
  });

  void test("down --delete with nothing running changes nothing", () => {
    const repo = dryRunRepo();
    const result = runDry(repo, ["down", "--delete"]);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.existsSync(repo.log), false, "a tripwire ran");
  });

  void test("--help prints the whole usage, --dev-client included", () => {
    const result = runDry(dryRunRepo(), ["--help"]);

    assert.equal(result.status, 0, result.stderr);
    assert.match(
      result.stdout,
      /up --cloud \[--build \| --dev-client <EAS build id>\]/u
    );
    assert.match(result.stdout, /--dev-client installs that build/u);
    // The last line of the usage block, so the printed range still ends there.
    assert.match(result.stdout, /simulator and the test User\n$/u);
  });

  void test("an unknown argument is a usage error", () => {
    const result = runDry(dryRunRepo(), ["sideways"]);

    assert.equal(result.status, 2);
    assert.match(result.stderr, /Usage:/u);
  });
});
