import { describe, expect, it } from "vitest";

import {
  CreatorCodesUnavailableError,
  creatorCodesFromEnv,
} from "../creator-codes.js";
import type { Creator, CreatorCodes } from "../creator-codes.js";
import { PUBLIC_CACHE_CONTROL } from "../schemas.js";
import { testApp } from "../test/harness.js";

const MIKE: Creator = {
  code: "TESTMIKE",
  name: "Test Creator",
  photoUrl: "https://cdn.winwinkit.com/mike.png",
};

/** A WinWinKit stand-in knowing `creators` by their code, recording each code asked. */
const fakeCreatorCodes = (creators: readonly Creator[] = [MIKE]) => {
  const asked: string[] = [];

  const creatorCodes: CreatorCodes = {
    claimCode: () => {
      throw new Error("A lookup never claims");
    },
    findClaimedCode: () => {
      throw new Error("A lookup never reads a User");
    },
    findCreator: (code) => {
      asked.push(code);

      return Promise.resolve(
        creators.find((creator) => creator.code === code) ?? null
      );
    },
  };

  return { asked, creatorCodes };
};

/** A WinWinKit stand-in that always fails with `error`. */
const failingCreatorCodes = (error: Error): CreatorCodes => ({
  claimCode: () => {
    throw error;
  },
  findClaimedCode: () => {
    throw error;
  },
  findCreator: () => {
    throw error;
  },
});

describe("gET /v1/creators/{code}", () => {
  it("answers a Creator's active code with the Creator, without a token", async () => {
    const { creatorCodes } = fakeCreatorCodes();
    const { app, reported } = testApp({ creatorCodes });

    const response = await app.request("/v1/creators/TESTMIKE");

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe(PUBLIC_CACHE_CONTROL);
    await expect(response.json()).resolves.toStrictEqual({
      data: {
        code: "TESTMIKE",
        name: "Test Creator",
        photo_url: "https://cdn.winwinkit.com/mike.png",
      },
    });
    expect(reported).toStrictEqual([]);
  });

  it.each(["testmike", "TestMike", "tEsTmIkE"])(
    "answers %s in capitals, asking WinWinKit in capitals",
    async (code) => {
      const { asked, creatorCodes } = fakeCreatorCodes();
      const { app } = testApp({ creatorCodes });

      const response = await app.request(`/v1/creators/${code}`);

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({
        data: { code: "TESTMIKE" },
      });
      expect(asked).toStrictEqual(["TESTMIKE"]);
    }
  );

  it("answers a Creator without a photo with photo_url null", async () => {
    const { creatorCodes } = fakeCreatorCodes([{ ...MIKE, photoUrl: null }]);
    const { app } = testApp({ creatorCodes });

    const response = await app.request("/v1/creators/TESTMIKE");

    await expect(response.json()).resolves.toMatchObject({
      data: { photo_url: null },
    });
  });

  it("answers 404 for a code that isn't an active Creator's", async () => {
    // The client answers no Creator for an unknown, switched-off, promo or
    // referral code alike (creator-codes.test.ts).
    const { asked, creatorCodes } = fakeCreatorCodes();
    const { app, reported } = testApp({ creatorCodes });

    const response = await app.request("/v1/creators/NOPE1234");

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toStrictEqual({
      error: { code: "not_found", message: "No Creator has this code" },
    });
    expect(asked).toStrictEqual(["NOPE1234"]);
    expect(reported).toStrictEqual([]);
  });

  it.each([
    ["too short", "ABC"],
    ["too long", "ABCDEFGHIJKLM"],
    ["a dash", "TEST-MIKE"],
    ["a space", "TEST%20MIKE"],
    ["a letter outside A to Z", "M%C3%8FKE"],
    ["an underscore", "TEST_MIKE"],
  ])(
    "answers 404 for a code with %s without asking WinWinKit",
    async (_why, code) => {
      const { asked, creatorCodes } = fakeCreatorCodes();
      const { app } = testApp({ creatorCodes });

      const response = await app.request(`/v1/creators/${code}`);

      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toStrictEqual({
        error: { code: "not_found", message: "No Creator has this code" },
      });
      expect(asked).toStrictEqual([]);
    }
  );

  it("answers a reported, uncached 503 when WinWinKit fails", async () => {
    const failure = new CreatorCodesUnavailableError("WinWinKit answered 500");

    const { app, reported } = testApp({
      creatorCodes: failingCreatorCodes(failure),
    });

    const response = await app.request("/v1/creators/TESTMIKE");

    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toStrictEqual({
      error: {
        code: "creator_codes_unavailable",
        message: "Creator codes are unavailable; try again",
      },
    });
    expect(reported).toStrictEqual([failure]);
  });

  it("answers a reported 503 without asking anyone when the key is missing", async () => {
    const { app, reported } = testApp({
      creatorCodes: creatorCodesFromEnv(
        { WINWINKIT_API_KEY: undefined },
        {
          fetch: () => {
            throw new Error("Nothing should be asked without a key");
          },
        }
      ),
    });

    const response = await app.request("/v1/creators/TESTMIKE");

    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(reported).toHaveLength(1);
    expect(reported[0]).toBeInstanceOf(CreatorCodesUnavailableError);
  });

  it("fails anything else as a reported 500", async () => {
    const bug = new Error("A bug");

    const { app, reported } = testApp({
      creatorCodes: failingCreatorCodes(bug),
    });

    const response = await app.request("/v1/creators/TESTMIKE");

    expect(response.status).toBe(500);
    expect(reported).toStrictEqual([bug]);
  });

  it("isn't rate limited or identified, being public", async () => {
    const { creatorCodes } = fakeCreatorCodes();
    const { app, identified } = testApp({ creatorCodes });

    await app.request("/v1/creators/TESTMIKE");

    expect(identified).toStrictEqual([]);
  });
});
