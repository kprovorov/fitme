import { describe, expect, it } from "vitest";

import { CreatorCodeStoreUnavailableError } from "../creator-code-store.js";
import type {
  CreatorCodeStore,
  StoredCreatorCode,
} from "../creator-code-store.js";
import { CreatorCodesUnavailableError } from "../creator-codes.js";
import type { Creator, CreatorCodes } from "../creator-codes.js";
import { signedInAs, testApp } from "../test/harness.js";

const USER_ID = "user_creator_code_test";

const MIKE: Creator = {
  code: "TESTMIKE",
  name: "Test Creator",
  photoUrl: "https://cdn.winwinkit.com/mike.png",
};

const ANNA: Creator = {
  code: "TESTANNA",
  name: "Other Creator",
  photoUrl: null,
};

interface FakeWinWinKitOptions {
  /** The Creators WinWinKit knows, active unless in `switchedOff`. */
  creators?: readonly Creator[];
  /** Codes WinWinKit already holds per User id (one claim per User). */
  claims?: Record<string, string>;
  /** Codes switched off: looked up only with `includeSwitchedOff`, never claimed. */
  switchedOff?: readonly string[];
  /** Fails every call with this error. */
  failWith?: Error;
}

/**
 * A WinWinKit stand-in with WinWinKit's rule: one claim per User, the first
 * one wins. Records each lookup and claim.
 */
const fakeWinWinKit = ({
  claims = {},
  creators = [MIKE, ANNA],
  failWith,
  switchedOff = [],
}: FakeWinWinKitOptions = {}) => {
  const held = new Map(Object.entries(claims));
  const looked: string[] = [];
  const claimed: { code: string; userId: string }[] = [];

  const creatorCodes: CreatorCodes = {
    claimCode: (userId, code) => {
      if (failWith) {
        return Promise.reject(failWith);
      }

      claimed.push({ code, userId });

      const holding = held.get(userId);

      if (holding !== undefined) {
        return Promise.resolve(
          holding === code
            ? { status: "claimed" }
            : { code: holding, status: "held" }
        );
      }

      const known = creators.some((creator) => creator.code === code);

      if (!known || switchedOff.includes(code)) {
        return Promise.resolve({ status: "unknown_code" });
      }

      held.set(userId, code);

      return Promise.resolve({ status: "claimed" });
    },
    findClaimedCode: (userId) => {
      if (failWith) {
        return Promise.reject(failWith);
      }

      const holding = held.get(userId);

      return Promise.resolve(holding === undefined ? null : { code: holding });
    },
    findCreator: (code, options) => {
      if (failWith) {
        return Promise.reject(failWith);
      }

      looked.push(code);

      const creator = creators.find((each) => each.code === code) ?? null;

      if (
        creator &&
        switchedOff.includes(code) &&
        !options?.includeSwitchedOff
      ) {
        return Promise.resolve(null);
      }

      return Promise.resolve(creator);
    },
  };

  return { claimed, creatorCodes, held, looked };
};

/**
 * Clerk's public metadata stand-in: each User's `creatorCode`, with reads and
 * writes that can be made to fail.
 */
const fakeStore = (initial: Record<string, StoredCreatorCode> = {}) => {
  const stored = new Map(Object.entries(initial));
  const failures = { reads: 0, writes: 0 };

  const store: CreatorCodeStore = {
    read: (userId) => {
      if (failures.reads > 0) {
        failures.reads -= 1;

        return Promise.reject(
          new CreatorCodeStoreUnavailableError("Clerk answered 500")
        );
      }

      return Promise.resolve(stored.get(userId) ?? null);
    },
    write: (userId, creatorCode) => {
      if (failures.writes > 0) {
        failures.writes -= 1;

        return Promise.reject(
          new CreatorCodeStoreUnavailableError("Clerk answered 500")
        );
      }

      stored.set(userId, creatorCode);

      return Promise.resolve();
    },
  };

  return { failures, store, stored };
};

const enter = (app: ReturnType<typeof testApp>["app"], body: unknown) =>
  app.request("/v1/creator-code", {
    body: JSON.stringify(body),
    headers: { ...signedInAs(USER_ID), "content-type": "application/json" },
    method: "PUT",
  });

const setUp = (
  winWinKit: FakeWinWinKitOptions = {},
  initial: Record<string, StoredCreatorCode> = {}
) => {
  const wwk = fakeWinWinKit(winWinKit);
  const clerk = fakeStore(initial);

  const harness = testApp({
    creatorCodeStore: clerk.store,
    creatorCodes: wwk.creatorCodes,
  });

  return { ...harness, clerk, wwk };
};

describe("pUT /v1/creator-code", () => {
  it("links the User to the Creator and keeps the code and name in their metadata", async () => {
    const { app, clerk, reported, wwk } = setUp();

    const response = await enter(app, { code: "TESTMIKE" });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      data: { code: "TESTMIKE", creator_name: "Test Creator" },
    });
    expect(clerk.stored.get(USER_ID)).toStrictEqual({
      code: "TESTMIKE",
      name: "Test Creator",
    });
    expect(wwk.claimed).toStrictEqual([{ code: "TESTMIKE", userId: USER_ID }]);
    expect(reported).toStrictEqual([]);
  });

  it.each(["testmike", "TestMike", " TESTMIKE "])(
    "takes %j in any case and claims it in capitals",
    async (code) => {
      const { app, clerk, wwk } = setUp();

      const response = await enter(app, { code });

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toStrictEqual({
        data: { code: "TESTMIKE", creator_name: "Test Creator" },
      });
      expect(wwk.claimed).toStrictEqual([
        { code: "TESTMIKE", userId: USER_ID },
      ]);
      expect(clerk.stored.get(USER_ID)?.code).toBe("TESTMIKE");
    }
  );

  it.each(["TESTMIKE", "testmike"])(
    "answers the same again for the same code (%s), claiming nothing more",
    async (again) => {
      const { app, wwk } = setUp();

      await enter(app, { code: "TESTMIKE" });
      const response = await enter(app, { code: again });

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toStrictEqual({
        data: { code: "TESTMIKE", creator_name: "Test Creator" },
      });
      expect(wwk.claimed).toHaveLength(1);
    }
  );

  it("refuses another code with 409 naming the User's, claiming and replacing nothing", async () => {
    const { app, clerk, wwk } = setUp();

    await enter(app, { code: "TESTMIKE" });
    const response = await enter(app, { code: "TESTANNA" });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toStrictEqual({
      error: {
        code: "creator_code_already_set",
        message: "The User already has the Creator code TESTMIKE",
      },
    });
    expect(wwk.claimed).toHaveLength(1);
    expect(wwk.looked).toStrictEqual(["TESTMIKE"]);
    expect(clerk.stored.get(USER_ID)?.code).toBe("TESTMIKE");
  });

  it("refuses another code from the metadata alone, even a code that doesn't exist", async () => {
    const { app, wwk } = setUp(
      {},
      { [USER_ID]: { code: "TESTMIKE", name: "Test Creator" } }
    );

    const response = await enter(app, { code: "NOPE1234" });

    expect(response.status).toBe(409);
    expect(wwk.looked).toStrictEqual([]);
    expect(wwk.claimed).toStrictEqual([]);
  });

  it.each([
    ["doesn't exist", { creators: [MIKE] }],
    ["is switched off", { switchedOff: ["TESTANNA"] }],
  ])(
    "answers 404 for a code that %s, claiming nothing",
    async (_why, winWinKit) => {
      const { app, clerk, wwk } = setUp(winWinKit);

      const response = await enter(app, { code: "TESTANNA" });

      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toStrictEqual({
        error: {
          code: "unknown_creator_code",
          message: "No Creator has this code",
        },
      });
      expect(wwk.claimed).toStrictEqual([]);
      expect(clerk.stored.size).toBe(0);
    }
  );

  it.each(["ABC", "TEST-MIKE", "ABCDEFGHIJKLM", ""])(
    "answers 404 for %j, which can't be a code, without looking it up or claiming it",
    async (code) => {
      const { app, wwk } = setUp();

      const response = await enter(app, { code });

      expect(response.status).toBe(404);
      expect(wwk.looked).toStrictEqual([]);
      expect(wwk.claimed).toStrictEqual([]);
    }
  );

  it("keeps the code a lost answer claimed, even once it's switched off", async () => {
    const { app, clerk, wwk } = setUp({
      claims: { [USER_ID]: "TESTMIKE" },
      switchedOff: ["TESTMIKE"],
    });

    const response = await enter(app, { code: "TESTMIKE" });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      data: { code: "TESTMIKE", creator_name: "Test Creator" },
    });
    expect(clerk.stored.get(USER_ID)?.code).toBe("TESTMIKE");
    expect(wwk.claimed).toStrictEqual([]);
  });

  it.each(["NOPE1234", "AB"])(
    "answers %j with 409 for a User WinWinKit already holds a code for, keeping it",
    async (code) => {
      const { app, clerk, wwk } = setUp({ claims: { [USER_ID]: "TESTANNA" } });

      const response = await enter(app, { code });

      expect(response.status).toBe(409);
      expect(clerk.stored.get(USER_ID)?.code).toBe("TESTANNA");
      expect(wwk.claimed).toStrictEqual([]);
    }
  );

  it("answers 404 when the code is switched off between the lookup and the claim", async () => {
    const wwk = fakeWinWinKit({ switchedOff: ["TESTMIKE"] });
    const clerk = fakeStore();

    const { app } = testApp({
      creatorCodeStore: clerk.store,
      creatorCodes: {
        ...wwk.creatorCodes,
        // The lookup still saw it active.
        findCreator: () => Promise.resolve(MIKE),
      },
    });

    const response = await enter(app, { code: "TESTMIKE" });

    expect(response.status).toBe(404);
    expect(clerk.stored.size).toBe(0);
  });

  it("repairs a claim whose answer was lost: the next try answers it", async () => {
    const { app, clerk, reported, wwk } = setUp();
    clerk.failures.writes = 1;

    const first = await enter(app, { code: "TESTMIKE" });

    expect({
      claimed: wwk.held.get(USER_ID),
      reported: reported.length,
      status: first.status,
      stored: clerk.stored.size,
    }).toStrictEqual({
      claimed: "TESTMIKE",
      reported: 1,
      status: 503,
      stored: 0,
    });

    const second = await enter(app, { code: "TESTMIKE" });

    expect(second.status).toBe(200);
    await expect(second.json()).resolves.toStrictEqual({
      data: { code: "TESTMIKE", creator_name: "Test Creator" },
    });
    expect(clerk.stored.get(USER_ID)).toStrictEqual({
      code: "TESTMIKE",
      name: "Test Creator",
    });
  });

  it("answers WinWinKit's claim of the same code as a success and writes it", async () => {
    const { app, clerk } = setUp({ claims: { [USER_ID]: "TESTMIKE" } });

    const response = await enter(app, { code: "testmike" });

    expect(response.status).toBe(200);
    expect(clerk.stored.get(USER_ID)).toStrictEqual({
      code: "TESTMIKE",
      name: "Test Creator",
    });
  });

  it("answers WinWinKit's claim of another code as 409, writing the code it holds", async () => {
    const { app, clerk } = setUp({ claims: { [USER_ID]: "TESTANNA" } });

    const response = await enter(app, { code: "TESTMIKE" });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toStrictEqual({
      error: {
        code: "creator_code_already_set",
        message: "The User already has the Creator code TESTANNA",
      },
    });
    expect(clerk.stored.get(USER_ID)).toStrictEqual({
      code: "TESTANNA",
      name: "Other Creator",
    });
  });

  it("writes the code WinWinKit holds even once it's switched off", async () => {
    const { app, clerk } = setUp({
      claims: { [USER_ID]: "TESTANNA" },
      switchedOff: ["TESTANNA"],
    });

    const response = await enter(app, { code: "TESTMIKE" });

    expect(response.status).toBe(409);
    expect(clerk.stored.get(USER_ID)).toStrictEqual({
      code: "TESTANNA",
      name: "Other Creator",
    });
  });

  it("answers 409 without a name when WinWinKit no longer says which code the User holds", async () => {
    const clerk = fakeStore();

    const { app } = testApp({
      creatorCodeStore: clerk.store,
      creatorCodes: {
        claimCode: () => Promise.resolve({ code: null, status: "held" }),
        findClaimedCode: () => Promise.resolve({ code: null }),
        findCreator: () => Promise.resolve(MIKE),
      },
    });

    const response = await enter(app, { code: "TESTMIKE" });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toStrictEqual({
      error: {
        code: "creator_code_already_set",
        message: "The User already has a Creator code",
      },
    });
    expect(clerk.stored.size).toBe(0);
  });

  it("answers a reported 503 when WinWinKit doesn't answer", async () => {
    const failure = new CreatorCodesUnavailableError("WinWinKit answered 500");
    const { app, clerk, reported } = setUp({ failWith: failure });

    const response = await enter(app, { code: "TESTMIKE" });

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toStrictEqual({
      error: {
        code: "creator_codes_unavailable",
        message: "Creator codes are unavailable; try again",
      },
    });
    expect(reported).toStrictEqual([failure]);
    expect(clerk.stored.size).toBe(0);
  });

  it("answers a reported 503 when Clerk doesn't answer, claiming nothing", async () => {
    const { app, clerk, reported, wwk } = setUp();
    clerk.failures.reads = 1;

    const response = await enter(app, { code: "TESTMIKE" });

    expect(response.status).toBe(503);
    expect(reported).toHaveLength(1);
    expect(reported[0]).toBeInstanceOf(CreatorCodeStoreUnavailableError);
    expect(wwk.claimed).toStrictEqual([]);
  });

  it.each([
    ["no code", {}],
    ["a code that isn't text", { code: 1234 }],
    ["an unknown field", { code: "TESTMIKE", email: "a@b.c" }],
  ])("answers 400 for a body with %s", async (_why, body) => {
    const { app, wwk } = setUp();

    const response = await enter(app, body);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "invalid_request" },
    });
    expect(wwk.claimed).toStrictEqual([]);
  });

  it("answers 401 without a token", async () => {
    const { app, wwk } = setUp();

    const response = await app.request("/v1/creator-code", {
      body: JSON.stringify({ code: "TESTMIKE" }),
      headers: { "content-type": "application/json" },
      method: "PUT",
    });

    expect(response.status).toBe(401);
    expect(wwk.claimed).toStrictEqual([]);
  });

  it("is identified as the caller", async () => {
    const { app, identified } = setUp();

    await enter(app, { code: "TESTMIKE" });

    expect(identified).toStrictEqual([USER_ID]);
  });
});
