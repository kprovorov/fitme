import { describe, expect, it } from "vitest";

import {
  CreatorCodeStoreUnavailableError,
  clerkCreatorCodeStore,
  creatorCodeStoreFromEnv,
} from "../creator-code-store.js";

const SECRET_KEY = "test-clerk-backend-key";
const USER_ID = "user_store_test";

interface SentRequest {
  authorization: string | null;
  body: unknown;
  method: string;
  url: string;
}

/** A `fetch` answering `answer` for every request, recording what was sent. */
const stubClerk = (answer: () => Promise<Response> | Response) => {
  const sent: SentRequest[] = [];

  const fetch = (url: string, init: RequestInit) => {
    sent.push({
      authorization: new Headers(init.headers).get("authorization"),
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      method: init.method ?? "GET",
      url,
    });

    return Promise.resolve(answer());
  };

  return { fetch, sent };
};

const json = (status: number, body: unknown) => Response.json(body, { status });

const clerkUser = (publicMetadata: unknown) => ({
  id: USER_ID,
  public_metadata: publicMetadata,
});

const store = (fetch: ReturnType<typeof stubClerk>["fetch"]) =>
  clerkCreatorCodeStore({ fetch, secretKey: SECRET_KEY });

describe("the Creator code kept in Clerk", () => {
  it("reads the User's creatorCode from their public metadata", async () => {
    const { fetch, sent } = stubClerk(() =>
      json(
        200,
        clerkUser({
          creatorCode: { code: "TESTMIKE", name: "Test Creator" },
          other: true,
        })
      )
    );

    await expect(store(fetch).read(USER_ID)).resolves.toStrictEqual({
      code: "TESTMIKE",
      name: "Test Creator",
    });
    expect(sent).toStrictEqual([
      {
        authorization: `Bearer ${SECRET_KEY}`,
        body: undefined,
        method: "GET",
        url: `https://api.clerk.com/v1/users/${USER_ID}`,
      },
    ]);
  });

  it.each([
    ["no metadata", {}],
    ["null metadata", null],
    ["something else under the key", { creatorCode: "TESTMIKE" }],
    ["a code without a name", { creatorCode: { code: "TESTMIKE" } }],
  ])("reads no Creator code from %s", async (_why, metadata) => {
    const { fetch } = stubClerk(() => json(200, clerkUser(metadata)));

    await expect(store(fetch).read(USER_ID)).resolves.toBeNull();
  });

  it("writes creatorCode alone through Clerk's merge, leaving other keys alone", async () => {
    const { fetch, sent } = stubClerk(() => json(200, clerkUser({})));

    await store(fetch).write(USER_ID, {
      code: "TESTMIKE",
      name: "Test Creator",
    });

    expect(sent).toStrictEqual([
      {
        authorization: `Bearer ${SECRET_KEY}`,
        body: {
          public_metadata: {
            creatorCode: { code: "TESTMIKE", name: "Test Creator" },
          },
        },
        method: "PATCH",
        url: `https://api.clerk.com/v1/users/${USER_ID}/metadata`,
      },
    ]);
  });

  it.each([401, 404, 429, 500])(
    "fails as unavailable, without the key, when Clerk answers %i",
    async (status) => {
      const { fetch } = stubClerk(() =>
        json(status, { errors: [{ message: SECRET_KEY }] })
      );

      const failures = await Promise.all([
        store(fetch)
          .read(USER_ID)
          .catch((error: unknown) => error),
        store(fetch)
          .write(USER_ID, { code: "TESTMIKE", name: "Test Creator" })
          .catch((error: unknown) => error),
      ]);

      for (const failure of failures) {
        expect(failure).toBeInstanceOf(CreatorCodeStoreUnavailableError);
        expect(String(failure)).not.toContain(SECRET_KEY);
      }
    }
  );

  it("fails as unavailable when the request fails", async () => {
    const { fetch } = stubClerk(() =>
      Promise.reject(new TypeError(`fetch failed ${SECRET_KEY}`))
    );

    const failure = await store(fetch)
      .read(USER_ID)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(CreatorCodeStoreUnavailableError);
    expect(String(failure)).not.toContain(SECRET_KEY);
  });

  it("gives up on Clerk after the timeout", async () => {
    const fetch = (_url: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => {
          reject(new Error("The request was aborted"));
        });
      });

    await expect(
      clerkCreatorCodeStore({
        fetch,
        secretKey: SECRET_KEY,
        timeoutMs: 10,
      }).read(USER_ID)
    ).rejects.toBeInstanceOf(CreatorCodeStoreUnavailableError);
  });

  it.each([undefined, ""])(
    "asks no one when CLERK_SECRET_KEY is %j",
    async (secretKey) => {
      const { fetch, sent } = stubClerk(() => json(200, clerkUser({})));

      const fromEnv = creatorCodeStoreFromEnv(
        { CLERK_SECRET_KEY: secretKey },
        { fetch }
      );

      await expect(fromEnv.read(USER_ID)).rejects.toBeInstanceOf(
        CreatorCodeStoreUnavailableError
      );
      await expect(
        fromEnv.write(USER_ID, { code: "TESTMIKE", name: "Test Creator" })
      ).rejects.toBeInstanceOf(CreatorCodeStoreUnavailableError);
      expect(sent).toStrictEqual([]);
    }
  );
});
