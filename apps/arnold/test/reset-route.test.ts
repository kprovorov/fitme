import type { RouteHandlerArgs } from "eve/channels";
import { eveChannel } from "eve/channels/eve";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import arnoldChannel from "../agent/channels/eve";
import { accountDeletionReset } from "../agent/lib/reset-auth";

const SECRET = "reset-secret-0123456789abcdef0123456789abcdef";
const SESSION_ID = "wrun_alice";

/**
 * eve's in-process session registry (since 1.10), where `readSessionMembers`
 * looks a session up first: a run whose `$eve.session_readers` attribute lists
 * who may use it. These are eve internals, read here on purpose: when a later
 * eve stores members elsewhere this test fails, which is the moment to check
 * that the reset still gets past them (FIT-1070). eve 1.22 moved the registry
 * from a global symbol into its map of globals, `__eve_globals__` (FIT-1347).
 */
const EVE_GLOBALS = "__eve_globals__";
const EVE_HOSTS = "eve.hosts";

const eveGlobals = (): Map<unknown, unknown> => {
  const globals: unknown = Object.getOwnPropertyDescriptor(
    globalThis,
    EVE_GLOBALS
  )?.value;

  if (globals instanceof Map) {
    return globals;
  }

  const created = new Map<unknown, unknown>();

  Reflect.set(globalThis, EVE_GLOBALS, created);

  return created;
};

const sessionRuns = (): Map<unknown, unknown> => {
  const globals = eveGlobals();
  const hosts = globals.get(EVE_HOSTS);

  if (
    typeof hosts === "object" &&
    hosts !== null &&
    "runs" in hosts &&
    hosts.runs instanceof Map
  ) {
    return hosts.runs;
  }

  const runs = new Map<unknown, unknown>();

  globals.set(EVE_HOSTS, {
    remoteBindings: new Map(),
    routes: new Set(),
    runs,
    streams: new Map(),
  });

  return runs;
};

const unexpectedOperation = (): never => {
  throw new Error("the reset route test does not support this operation");
};

let ended: { reason?: string }[] = [];

const resetThrough = async (channel: typeof arnoldChannel) => {
  const route = channel.routes.find(
    (candidate) =>
      candidate.transport === "http" &&
      candidate.method === "POST" &&
      candidate.path === "/eve/v1/session/:sessionId/reset"
  );

  if (route?.transport !== "http") {
    throw new Error("the eve channel has no session reset route");
  }

  const args: RouteHandlerArgs = {
    // eve 1.0's session handle: the route only ends; anything else fails.
    attachSession: () => ({
      cancel: unexpectedOperation,
      clear: unexpectedOperation,
      compact: unexpectedOperation,
      // eve 1.11's handle also posts a reply or custom data: neither is used.
      emitData: unexpectedOperation,
      end: async (options) => {
        ended.push({ reason: options?.reason });

        return await Promise.resolve({
          deliveryId: "del_reset",
          result: unexpectedOperation,
          sessionId: SESSION_ID,
          stream: unexpectedOperation,
        });
      },
      // eve 1.26's read of the running turn: not used either.
      getTurnState: unexpectedOperation,
      id: SESSION_ID,
      prewarm: unexpectedOperation,
      reply: unexpectedOperation,
      respond: unexpectedOperation,
      send: unexpectedOperation,
      stream: unexpectedOperation,
    }),
    describe: unexpectedOperation,
    experimental: { subscriptions: { emit: unexpectedOperation } },
    from: unexpectedOperation,
    invokeTool: unexpectedOperation,
    listSkillFiles: unexpectedOperation,
    params: { sessionId: SESSION_ID },
    readSkill: unexpectedOperation,
    requestIp: null,
    resolveSession: unexpectedOperation,
    to: unexpectedOperation,
    waitUntil: unexpectedOperation,
  };

  return await route.handler(
    new Request(`http://arnold.test/eve/v1/session/${SESSION_ID}/reset`, {
      body: JSON.stringify({ reason: "account deleted" }),
      headers: {
        authorization: `Bearer ${SECRET}`,
        "content-type": "application/json",
      },
      method: "POST",
    }),
    args
  );
};

describe("account deletion resetting a User's session (eve 1.10+)", () => {
  beforeEach(() => {
    ended = [];
    vi.stubEnv("ARNOLD_RESET_SECRET", SECRET);
    // A session the User started: the reset secret isn't one of its members.
    sessionRuns().set(SESSION_ID, () => ({
      attributes: { "$eve.session_readers": "clerk:user:user_alice" },
    }));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    sessionRuns().delete(SESSION_ID);
  });

  it("ends the session through Arnold's channel", async () => {
    const response = await resetThrough(arnoldChannel);

    expect(response.status).toBe(202);
    expect(ended).toStrictEqual([{ reason: "account deleted" }]);
  });

  it("ends a session eve recorded a channel address for (eve 1.19+)", async () => {
    sessionRuns().set(SESSION_ID, () => ({
      attributes: {
        "$eve.session_address": "eve:op:0123456789abcdef0123456789abcdef",
        "$eve.session_readers": "clerk:user:user_alice",
      },
    }));

    const response = await resetThrough(arnoldChannel);

    expect(response.status).toBe(202);
    expect(ended).toStrictEqual([{ reason: "account deleted" }]);
  });

  it("would be refused as session_not_active without the channel's session access", async () => {
    const withoutAccess = eveChannel({ auth: [accountDeletionReset()] });

    const response = await resetThrough(withoutAccess);

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      code: "session_not_active",
    });
    expect(ended).toStrictEqual([]);
  });
});
