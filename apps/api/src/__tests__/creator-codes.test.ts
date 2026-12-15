import { describe, expect, it } from "vitest";

import {
  CreatorCodesUnavailableError,
  creatorCodesFromEnv,
  winWinKitCreatorCodes,
} from "../creator-codes.js";

const API_KEY = "wwk_secret_test_key";

interface SentRequest {
  apiKey: string | null;
  url: string;
}

/** A `fetch` answering `answer` for every request, recording what was sent. */
const stubFetch = (answer: () => Promise<Response> | Response) => {
  const sent: SentRequest[] = [];

  const fetch = (url: string, init: RequestInit) => {
    sent.push({ apiKey: new Headers(init.headers).get("x-api-key"), url });

    return Promise.resolve(answer());
  };

  return { fetch, sent };
};

const json = (status: number, body: unknown) => Response.json(body, { status });

/** WinWinKit's Get Code answer for an affiliate (Creator) code. */
const affiliateCode = (
  overrides: Partial<{
    code: string;
    entity: object;
    is_active: boolean;
    type: string;
  }> = {}
) => ({
  data: {
    code: "TESTMIKE",
    entity: {
      logo_url: "https://cdn.winwinkit.com/mike.png",
      name: "Test Creator",
      platforms: [],
    },
    is_active: true,
    rewards: {},
    type: "affiliate",
    ...overrides,
  },
});

/** Every way an error carries text: its message, its JSON and its causes. */
const errorText = (error: unknown): string => {
  if (!(error instanceof Error)) {
    return String(error);
  }

  return [
    error.message,
    error.stack ?? "",
    JSON.stringify(error),
    error.cause === undefined ? "" : errorText(error.cause),
  ].join("\n");
};

const failureOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error;
  }

  throw new Error("Expected the lookup to fail");
};

describe(winWinKitCreatorCodes, () => {
  it("asks WinWinKit's Get Code for the code with the key and answers the Creator", async () => {
    const { fetch, sent } = stubFetch(() => json(200, affiliateCode()));
    const creatorCodes = winWinKitCreatorCodes({ apiKey: API_KEY, fetch });

    await expect(creatorCodes.findCreator("TESTMIKE")).resolves.toStrictEqual({
      code: "TESTMIKE",
      name: "Test Creator",
      photoUrl: "https://cdn.winwinkit.com/mike.png",
    });
    expect(sent).toStrictEqual([
      { apiKey: API_KEY, url: "https://api.winwinkit.com/codes/TESTMIKE" },
    ]);
  });

  it("spells the code in capitals whatever WinWinKit answers", async () => {
    const { fetch } = stubFetch(() =>
      json(200, affiliateCode({ code: "TestMike" }))
    );

    await expect(
      winWinKitCreatorCodes({ apiKey: API_KEY, fetch }).findCreator("TESTMIKE")
    ).resolves.toMatchObject({ code: "TESTMIKE" });
  });

  it.each([null, ""])(
    "answers no photo for a Creator whose logo is %j",
    async (logoUrl) => {
      const { fetch } = stubFetch(() =>
        json(
          200,
          affiliateCode({
            entity: { logo_url: logoUrl, name: "Test Creator", platforms: [] },
          })
        )
      );

      await expect(
        winWinKitCreatorCodes({ apiKey: API_KEY, fetch }).findCreator(
          "TESTMIKE"
        )
      ).resolves.toMatchObject({ photoUrl: null });
    }
  );

  it("answers no Creator for a code WinWinKit hasn't got", async () => {
    const { fetch } = stubFetch(() =>
      json(404, {
        errors: [
          {
            code: "NOT_FOUND.CODE",
            message: "Code Not Found",
            source: null,
            status: 404,
          },
        ],
      })
    );

    await expect(
      winWinKitCreatorCodes({ apiKey: API_KEY, fetch }).findCreator("NOPE1234")
    ).resolves.toBeNull();
  });

  it("answers no Creator for a switched-off code", async () => {
    const { fetch } = stubFetch(() =>
      json(200, affiliateCode({ is_active: false }))
    );

    await expect(
      winWinKitCreatorCodes({ apiKey: API_KEY, fetch }).findCreator("TESTMIKE")
    ).resolves.toBeNull();
  });

  it("answers a switched-off code's Creator when asked to include them", async () => {
    const { fetch } = stubFetch(() =>
      json(200, affiliateCode({ is_active: false }))
    );

    await expect(
      winWinKitCreatorCodes({ apiKey: API_KEY, fetch }).findCreator(
        "TESTMIKE",
        { includeSwitchedOff: true }
      )
    ).resolves.toMatchObject({ code: "TESTMIKE", name: "Test Creator" });
  });

  it.each([
    ["promo", { limit: 0 }],
    ["referral", { app_user_id: "user_42" }],
  ])("answers no Creator for a %s code", async (type, entity) => {
    const { fetch } = stubFetch(() =>
      json(200, affiliateCode({ entity, type }))
    );

    await expect(
      winWinKitCreatorCodes({ apiKey: API_KEY, fetch }).findCreator("SUMMER")
    ).resolves.toBeNull();
  });

  it.each([401, 429, 500, 503])(
    "fails as unavailable when WinWinKit answers %i",
    async (status) => {
      const { fetch } = stubFetch(() =>
        json(status, { errors: [{ code: "X", message: API_KEY, status }] })
      );

      const error = await failureOf(
        winWinKitCreatorCodes({ apiKey: API_KEY, fetch }).findCreator(
          "TESTMIKE"
        )
      );

      expect(error).toBeInstanceOf(CreatorCodesUnavailableError);
      expect(errorText(error)).not.toContain(API_KEY);
    }
  );

  it("fails as unavailable on an answer it can't read", async () => {
    const { fetch } = stubFetch(() => json(200, { data: { type: 7 } }));

    await expect(
      winWinKitCreatorCodes({ apiKey: API_KEY, fetch }).findCreator("TESTMIKE")
    ).rejects.toBeInstanceOf(CreatorCodesUnavailableError);
  });

  it("fails as unavailable when the request fails, without the key", async () => {
    const { fetch } = stubFetch(() =>
      Promise.reject(new TypeError("fetch failed"))
    );

    const error = await failureOf(
      winWinKitCreatorCodes({ apiKey: API_KEY, fetch }).findCreator("TESTMIKE")
    );

    expect(error).toBeInstanceOf(CreatorCodesUnavailableError);
    expect(errorText(error)).not.toContain(API_KEY);
  });

  it("keeps the key out of the error when fetch quotes the header value", async () => {
    // Node's own fetch refuses a header value with a newline before any
    // request, quoting the whole value in its message.
    const apiKey = "wwk_secret_test_key\nwith_a_newline";

    const error = await failureOf(
      winWinKitCreatorCodes({ apiKey, fetch: globalThis.fetch }).findCreator(
        "TESTMIKE"
      )
    );

    expect(error).toBeInstanceOf(CreatorCodesUnavailableError);
    expect(errorText(error)).not.toContain("wwk_secret_test_key");
  });

  it("gives up on WinWinKit after the timeout", async () => {
    const fetch = (_url: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => {
          reject(new Error("The request was aborted"));
        });
      });

    await expect(
      winWinKitCreatorCodes({
        apiKey: API_KEY,
        fetch,
        timeoutMs: 10,
      }).findCreator("TESTMIKE")
    ).rejects.toBeInstanceOf(CreatorCodesUnavailableError);
  });
});

describe(creatorCodesFromEnv, () => {
  it.each([undefined, ""])(
    "fails as unavailable without asking anyone when the key is %j",
    async (apiKey) => {
      const { fetch, sent } = stubFetch(() => json(200, affiliateCode()));

      await expect(
        creatorCodesFromEnv(
          { WINWINKIT_API_KEY: apiKey },
          { fetch }
        ).findCreator("TESTMIKE")
      ).rejects.toBeInstanceOf(CreatorCodesUnavailableError);
      expect(sent).toStrictEqual([]);
    }
  );

  it("asks WinWinKit with the environment's key", async () => {
    const { fetch, sent } = stubFetch(() => json(200, affiliateCode()));

    await creatorCodesFromEnv(
      { WINWINKIT_API_KEY: API_KEY },
      { fetch }
    ).findCreator("TESTMIKE");

    expect(sent.map((request) => request.apiKey)).toStrictEqual([API_KEY]);
  });
});
