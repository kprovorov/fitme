import { describe, expect, it } from "vitest";

import {
  WinWinKitUnreachableError,
  winWinKitConfig,
  winWinKitUserDeleter,
} from "../winwinkit.js";

const USER_ID = "user_2DeleteMe00000000000000";
const API_KEY = "wwk_secret_test_key";

/** Records each request WinWinKit gets and answers it with `answer`. */
const fakeWinWinKit = (
  answer: () => Promise<Response> = () =>
    Promise.resolve(new Response(null, { status: 204 }))
) => {
  const requests: Request[] = [];

  const fetch: typeof globalThis.fetch = (input, init) => {
    requests.push(new Request(input, init));

    return answer();
  };

  return { fetch, requests };
};

const notFound = () =>
  Response.json(
    {
      errors: [
        {
          code: "not_found",
          message: "The user has not been found.",
          source: null,
          status: 404,
        },
      ],
    },
    { status: 404 }
  );

const deleter = (fetch: typeof globalThis.fetch) =>
  winWinKitUserDeleter({ apiKey: API_KEY, fetch });

describe("winWinKit user deletion", () => {
  it("deletes the User once through Delete User with the secret key", async () => {
    const { fetch, requests } = fakeWinWinKit();

    await deleter(fetch)(USER_ID);

    expect(requests).toHaveLength(1);
    expect(requests[0]?.method).toBe("DELETE");
    expect(requests[0]?.url).toBe(`https://api.winwinkit.com/users/${USER_ID}`);
    expect(requests[0]?.headers.get("x-api-key")).toBe(API_KEY);
    expect(requests[0]?.headers.get("authorization")).toBeNull();
  });

  it("escapes the User id in the path", async () => {
    const { fetch, requests } = fakeWinWinKit();

    await deleter(fetch)("user/../x");

    expect(requests[0]?.url).toBe(
      "https://api.winwinkit.com/users/user%2F..%2Fx"
    );
  });

  it.each([200, 202, 204])("counts a %i as done", async (status) => {
    const { fetch } = fakeWinWinKit(() =>
      Promise.resolve(new Response(null, { status }))
    );

    await expect(deleter(fetch)(USER_ID)).resolves.toBeUndefined();
  });

  it("counts a User WinWinKit doesn't have (404) as done", async () => {
    const { fetch } = fakeWinWinKit(() => Promise.resolve(notFound()));

    await expect(deleter(fetch)(USER_ID)).resolves.toBeUndefined();
  });

  it("counts a repeat as done", async () => {
    const answers = [new Response(null, { status: 204 }), notFound()];

    const { fetch, requests } = fakeWinWinKit(() =>
      Promise.resolve(answers.shift() ?? new Response(null, { status: 500 }))
    );

    const remove = deleter(fetch);

    await remove(USER_ID);
    await remove(USER_ID);

    expect(requests).toHaveLength(2);
  });

  it.each([400, 401, 403, 409, 429, 500, 503])(
    "fails on a %i without the key in the message",
    async (status) => {
      const { fetch } = fakeWinWinKit(() =>
        Promise.resolve(
          Response.json(
            { errors: [{ code: "nope", message: API_KEY, status }] },
            { status }
          )
        )
      );

      const deletion = deleter(fetch)(USER_ID);

      await expect(deletion).rejects.toThrow(`HTTP ${status}`);
      await expect(deletion).rejects.not.toThrow(API_KEY);
    }
  );

  it("fails on a network failure carrying nothing of fetch's error, which can quote the key", async () => {
    const { fetch } = fakeWinWinKit(() =>
      Promise.reject(new TypeError(`Invalid header value: ${API_KEY}`))
    );

    const failure: unknown = await deleter(fetch)(USER_ID).catch(
      (error: unknown) => error
    );

    expect(failure).toBeInstanceOf(WinWinKitUnreachableError);
    expect({
      cause: (failure as Error).cause,
      message: (failure as Error).message,
    }).toStrictEqual({
      cause: undefined,
      message: "WinWinKit user deletion failed: no answer (TypeError)",
    });
    expect((failure as Error).stack).not.toContain(API_KEY);
  });

  it("fails on a timeout", async () => {
    const { fetch } = fakeWinWinKit(() =>
      Promise.reject(
        new DOMException("The operation timed out.", "TimeoutError")
      )
    );

    await expect(deleter(fetch)(USER_ID)).rejects.toThrow(
      "WinWinKit user deletion failed: no answer (TimeoutError)"
    );
  });

  it.each([
    ["no key", {}],
    ["an empty key", { apiKey: "" }],
  ])("throws with %s and calls nothing", async (_, options) => {
    const { fetch, requests } = fakeWinWinKit();

    await expect(
      winWinKitUserDeleter({ ...options, fetch })(USER_ID)
    ).rejects.toThrow("Missing WINWINKIT_API_KEY environment variable");
    expect(requests).toStrictEqual([]);
  });

  it("reads the key from the environment", () => {
    expect(winWinKitConfig({ WINWINKIT_API_KEY: API_KEY })).toStrictEqual({
      apiKey: API_KEY,
    });
  });
});
