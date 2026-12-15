import { describe, expect, it } from "vitest";

import {
  CreatorCodesUnavailableError,
  creatorCodesFromEnv,
  winWinKitCreatorCodes,
} from "../creator-codes.js";

const API_KEY = "wwk_secret_test_key";
const USER_ID = "user_claim_test";

interface SentRequest {
  apiKey: string | null;
  body: unknown;
  method: string;
  url: string;
}

/**
 * A `fetch` answering each request by its method and path (`POST
 * /users/{id}/claim-code`, `GET /users/{id}`), recording what was sent.
 */
const stubWinWinKit = (answers: Record<string, () => Response>) => {
  const sent: SentRequest[] = [];

  const fetch = (url: string, init: RequestInit) => {
    const method = init.method ?? "GET";

    sent.push({
      apiKey: new Headers(init.headers).get("x-api-key"),
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      method,
      url,
    });

    const answer = answers[`${method} ${new URL(url).pathname}`];

    if (!answer) {
      throw new Error(`Unanswered: ${method} ${url}`);
    }

    return Promise.resolve(answer());
  };

  return { fetch, sent };
};

const json = (status: number, body: unknown) => Response.json(body, { status });

/** WinWinKit's User with the code they claimed, or none. */
const user = (claimed: string | null | undefined) => ({
  app_user_id: USER_ID,
  referred_by:
    claimed === undefined
      ? null
      : {
          claimed_at: "2026-12-15T10:00:00.000Z",
          code: claimed,
          type: "affiliate",
        },
});

const CLAIM = `POST /users/${USER_ID}/claim-code`;
const GET_USER = `GET /users/${USER_ID}`;

const claim = (fetch: ReturnType<typeof stubWinWinKit>["fetch"]) =>
  winWinKitCreatorCodes({ apiKey: API_KEY, fetch }).claimCode(
    USER_ID,
    "TESTMIKE"
  );

describe("claiming a Creator code at WinWinKit", () => {
  it("claims the code for the User id, sending nothing but the code", async () => {
    const { fetch, sent } = stubWinWinKit({
      [CLAIM]: () => json(200, { data: { user: user("TESTMIKE") } }),
    });

    await expect(claim(fetch)).resolves.toStrictEqual({ status: "claimed" });
    expect(sent).toStrictEqual([
      {
        apiKey: API_KEY,
        body: { code: "TESTMIKE" },
        method: "POST",
        url: `https://api.winwinkit.com/users/${USER_ID}/claim-code`,
      },
    ]);
  });

  it("answers the code WinWinKit kept when it's another one", async () => {
    const { fetch } = stubWinWinKit({
      [CLAIM]: () => json(200, { data: { user: user("testanna") } }),
    });

    await expect(claim(fetch)).resolves.toStrictEqual({
      code: "TESTANNA",
      status: "held",
    });
  });

  it("answers an unknown code for WinWinKit's 404", async () => {
    const { fetch, sent } = stubWinWinKit({
      [CLAIM]: () => json(404, { errors: [] }),
    });

    await expect(claim(fetch)).resolves.toStrictEqual({
      status: "unknown_code",
    });
    expect(sent).toHaveLength(1);
  });

  it.each([
    [400, "TESTMIKE", { status: "claimed" }],
    [422, "testmike", { status: "claimed" }],
    [400, "TESTANNA", { code: "TESTANNA", status: "held" }],
    [403, null, { code: null, status: "held" }],
  ])(
    "reads the User after a %i refusal: holding %j",
    async (status, held, expected) => {
      const { fetch, sent } = stubWinWinKit({
        [CLAIM]: () => json(status, { errors: [] }),
        [GET_USER]: () => json(200, { data: user(held) }),
      });

      await expect(claim(fetch)).resolves.toStrictEqual(expected);
      expect(sent.map((request) => request.method)).toStrictEqual([
        "POST",
        "GET",
      ]);
    }
  );

  it.each([
    ["holds no code", () => json(200, { data: user(undefined) })],
    ["isn't known", () => json(404, { errors: [] })],
  ])(
    "answers an unknown code when a refused User %s",
    async (_why, getUser) => {
      const { fetch } = stubWinWinKit({
        [CLAIM]: () => json(422, { errors: [] }),
        [GET_USER]: getUser,
      });

      await expect(claim(fetch)).resolves.toStrictEqual({
        status: "unknown_code",
      });
    }
  );

  it.each([401, 429, 500, 503])(
    "fails as unavailable, without the key, when WinWinKit answers the claim %i",
    async (status) => {
      const { fetch } = stubWinWinKit({
        [CLAIM]: () => json(status, { errors: [{ message: API_KEY }] }),
        [GET_USER]: () => json(500, {}),
      });

      const error = await claim(fetch).catch((error_: unknown) => error_);

      expect(error).toBeInstanceOf(CreatorCodesUnavailableError);
      expect(String(error)).not.toContain(API_KEY);
    }
  );

  it("fails as unavailable when the User can't be read after a refusal", async () => {
    const { fetch } = stubWinWinKit({
      [CLAIM]: () => json(400, { errors: [] }),
      [GET_USER]: () => json(500, { errors: [] }),
    });

    await expect(claim(fetch)).rejects.toBeInstanceOf(
      CreatorCodesUnavailableError
    );
  });

  it("fails as unavailable on a claim answer it can't read", async () => {
    const { fetch } = stubWinWinKit({
      [CLAIM]: () => json(200, { data: { user: {} } }),
    });

    await expect(claim(fetch)).rejects.toBeInstanceOf(
      CreatorCodesUnavailableError
    );
  });

  it("claims nothing without a key", async () => {
    const { fetch, sent } = stubWinWinKit({});

    await expect(
      creatorCodesFromEnv({ WINWINKIT_API_KEY: "" }, { fetch }).claimCode(
        USER_ID,
        "TESTMIKE"
      )
    ).rejects.toBeInstanceOf(CreatorCodesUnavailableError);
    expect(sent).toStrictEqual([]);
  });
});

describe("reading the code a User claimed at WinWinKit", () => {
  const findClaimedCode = (fetch: ReturnType<typeof stubWinWinKit>["fetch"]) =>
    winWinKitCreatorCodes({ apiKey: API_KEY, fetch }).findClaimedCode(USER_ID);

  it.each([
    [
      "the code, in capitals",
      () => json(200, { data: user("testmike") }),
      { code: "TESTMIKE" },
    ],
    [
      "a code it no longer names",
      () => json(200, { data: user(null) }),
      { code: null },
    ],
    [
      "nothing before any claim",
      () => json(200, { data: user(undefined) }),
      null,
    ],
    ["nothing for a User it hasn't got", () => json(404, { errors: [] }), null],
  ])("answers %s", async (_what, getUser, expected) => {
    const { fetch, sent } = stubWinWinKit({ [GET_USER]: getUser });

    await expect(findClaimedCode(fetch)).resolves.toStrictEqual(expected);
    expect(sent.map((request) => request.method)).toStrictEqual(["GET"]);
  });

  it("fails as unavailable when WinWinKit fails", async () => {
    const { fetch } = stubWinWinKit({ [GET_USER]: () => json(500, {}) });

    await expect(findClaimedCode(fetch)).rejects.toBeInstanceOf(
      CreatorCodesUnavailableError
    );
  });
});
