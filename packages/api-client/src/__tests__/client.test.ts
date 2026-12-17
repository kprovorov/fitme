import { describe, expect, it, vi } from "vitest";

import { ApiError, createPublicApi, rateLimitedFor } from "../client";
import type { PublicApiFetch, PublicApiOptions } from "../client";

const BASE_URL = "https://api.test";

const answering = (response: () => Response) => {
  const fetch = vi.fn<PublicApiFetch>(
    async () => await Promise.resolve(response())
  );

  return fetch;
};

const clientWith = (
  fetch: PublicApiFetch,
  { baseUrl = BASE_URL, token = "session-token" } = {}
) =>
  createPublicApi({
    baseUrl: () => baseUrl,
    fetch,
    token: async () => await Promise.resolve(token),
  });

const patchProfile = async (api: ReturnType<typeof clientWith>) =>
  await api().PATCH("/v1/profile", { body: { measurement_system: "us" } });

/** The `ApiError` `promise` rejects with; anything else fails the test. */
const rejection = async (promise: Promise<unknown>): Promise<ApiError> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) {
      return error;
    }

    throw error;
  }

  throw new Error("Expected the call to reject with an ApiError");
};

const errorResponse = (
  status: number,
  code: string,
  headers: HeadersInit = {}
) =>
  Response.json(
    { error: { code, message: `${code} message` } },
    { headers, status }
  );

describe("public API client", () => {
  it("sends the body and the session token as the bearer", async () => {
    const fetch = answering(() =>
      Response.json({ data: { measurement_system: "us" } })
    );

    const { data } = await patchProfile(clientWith(fetch));

    expect(data).toStrictEqual({ data: { measurement_system: "us" } });
    const [[url, init]] = fetch.mock.calls;
    expect(url).toBe(`${BASE_URL}/v1/profile`);
    expect(init.method).toBe("PATCH");
    await expect(new Response(init.body).json()).resolves.toStrictEqual({
      measurement_system: "us",
    });
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer session-token"
    );
  });

  it("throws the API's code and message for an error answer", async () => {
    const error = await rejection(
      patchProfile(
        clientWith(answering(() => errorResponse(404, "profile_not_found")))
      )
    );

    expect(error).toMatchObject({
      code: "profile_not_found",
      message: "profile_not_found message",
      retryAfterSeconds: null,
      status: 404,
    });
  });

  it("carries Retry-After for a 429", async () => {
    const error = await rejection(
      patchProfile(
        clientWith(
          answering(() =>
            errorResponse(429, "rate_limited", { "Retry-After": "17" })
          )
        )
      )
    );

    expect(error).toMatchObject({ retryAfterSeconds: 17, status: 429 });
    expect(rateLimitedFor(error)).toBe(17);
  });

  it("waits a minute after a 429 whose Retry-After can't be read", async () => {
    const error = await rejection(
      patchProfile(
        clientWith(answering(() => errorResponse(429, "rate_limited")))
      )
    );

    expect(rateLimitedFor(error)).toBe(60);
  });

  it("throws the status for an answer that isn't the API's JSON", async () => {
    const error = await rejection(
      patchProfile(
        clientWith(answering(() => new Response("<html>", { status: 502 })))
      )
    );

    expect(error).toMatchObject({ code: null, status: 502 });
    expect(rateLimitedFor(error)).toBeNull();
  });

  it("throws for a network failure, with no status or code", async () => {
    const cause = new TypeError("Network request failed");

    const fetch = vi.fn<PublicApiFetch>().mockRejectedValue(cause);

    const error = await rejection(patchProfile(clientWith(fetch)));

    expect(error).toMatchObject({ code: null, status: null });
    expect(error.cause).toBe(cause);
  });

  it("throws for a token that can't be resolved, without a request", async () => {
    const fetch = answering(() => new Response(null, { status: 204 }));

    const api = createPublicApi({
      baseUrl: () => BASE_URL,
      fetch,
      token: async () => await Promise.reject(new Error("offline")),
    });

    const error = await rejection(patchProfile(api));

    expect(error).toMatchObject({ code: null, status: null });
    expect(fetch).not.toHaveBeenCalled();
  });

  describe("a 401", () => {
    // The API takes only `fresh-token`; a token minted before the request sat
    // in a stalled connection has expired by the time it lands.
    const authorizing = () =>
      vi.fn<PublicApiFetch>(async (_url, init) => {
        const bearer = new Headers(init.headers).get("Authorization");

        return await Promise.resolve(
          bearer === "Bearer fresh-token"
            ? Response.json({ data: { measurement_system: "us" } })
            : errorResponse(401, "unauthorized")
        );
      });

    const tokens = (fresh: string | null) =>
      vi.fn<PublicApiOptions["token"]>(
        async ({ fresh: isFresh }) =>
          await Promise.resolve(isFresh ? fresh : "stale-token")
      );

    it("is sent again, body and all, with a freshly minted token", async () => {
      const fetch = authorizing();
      const token = tokens("fresh-token");

      const { data } = await patchProfile(
        createPublicApi({ baseUrl: () => BASE_URL, fetch, token })
      );

      expect(data).toStrictEqual({ data: { measurement_system: "us" } });
      expect(token.mock.calls).toStrictEqual([
        [{ fresh: false }],
        [{ fresh: true }],
      ]);
      const [, [url, init]] = fetch.mock.calls;
      expect([url, init.method, fetch.mock.calls.length]).toStrictEqual([
        `${BASE_URL}/v1/profile`,
        "PATCH",
        2,
      ]);
      await expect(new Response(init.body).json()).resolves.toStrictEqual({
        measurement_system: "us",
      });
    });

    it("stands when the fresh token is the one that was refused", async () => {
      const fetch = authorizing();

      const error = await rejection(
        patchProfile(
          createPublicApi({
            baseUrl: () => BASE_URL,
            fetch,
            token: tokens("stale-token"),
          })
        )
      );

      expect(error).toMatchObject({ code: "unauthorized", status: 401 });
      expect(fetch).toHaveBeenCalledOnce();
    });

    it("is sent again only once", async () => {
      const fetch = answering(() => errorResponse(401, "unauthorized"));

      const error = await rejection(
        patchProfile(
          createPublicApi({
            baseUrl: () => BASE_URL,
            fetch,
            token: tokens("fresh-token"),
          })
        )
      );

      expect(error).toMatchObject({ code: "unauthorized", status: 401 });
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("stands for a request sent with no bearer", async () => {
      const fetch = answering(() => errorResponse(401, "unauthorized"));

      const error = await rejection(
        patchProfile(
          createPublicApi({
            baseUrl: () => BASE_URL,
            fetch,
            token: async () => await Promise.resolve(null),
          })
        )
      );

      expect(error).toMatchObject({ status: 401 });
      expect(fetch).toHaveBeenCalledOnce();
    });

    it.each([
      [
        "can't be minted",
        async () => await Promise.reject(new Error("offline")),
      ],
      ["is none", async () => await Promise.resolve(null)],
    ])("stands when a fresh token %s", async (_case, fresh) => {
      const fetch = authorizing();

      const error = await rejection(
        patchProfile(
          createPublicApi({
            baseUrl: () => BASE_URL,
            fetch,
            token: async ({ fresh: isFresh }) =>
              await (isFresh ? fresh() : Promise.resolve("stale-token")),
          })
        )
      );

      expect(error).toMatchObject({ code: "unauthorized", status: 401 });
      expect(fetch).toHaveBeenCalledOnce();
    });

    it("is a network failure when the second request can't be sent", async () => {
      const cause = new TypeError("Network request failed");

      const fetch = vi
        .fn<PublicApiFetch>()
        .mockResolvedValueOnce(errorResponse(401, "unauthorized"))
        .mockRejectedValueOnce(cause);

      const error = await rejection(
        patchProfile(
          createPublicApi({
            baseUrl: () => BASE_URL,
            fetch,
            token: tokens("fresh-token"),
          })
        )
      );

      expect(error).toMatchObject({ code: null, status: null });
      expect(error.cause).toBe(cause);
    });
  });

  it("throws without a request when the base URL is unset", async () => {
    const fetch = answering(() => new Response(null, { status: 204 }));

    const error = await rejection(
      (async () => await patchProfile(clientWith(fetch, { baseUrl: "" })))()
    );

    expect(error.status).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});
