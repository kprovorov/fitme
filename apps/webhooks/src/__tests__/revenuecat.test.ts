import { describe, expect, it } from "vitest";

import { revenueCatConfig, revenueCatCustomerDeleter } from "../revenuecat.js";

const USER_ID = "user_2DeleteMe00000000000000";
const API_KEY = "sk_v2DeleteKey0123456789abcdefghijklmnop";
const PROJECT_ID = "projd8c74340";

// Arnold's v1 key, which deletion must never pick up
const OTHER_KEY = "not-this-one";

/** Records each request RevenueCat gets and answers it with `answer`. */
const fakeRevenueCat = (
  answer: () => Promise<Response> = () =>
    Promise.resolve(
      Response.json({
        deleted_at: 1_658_399_423_658,
        id: USER_ID,
        object: "customer",
      })
    )
) => {
  const requests: Request[] = [];

  const fetch: typeof globalThis.fetch = (input, init) => {
    requests.push(new Request(input, init));

    return answer();
  };

  return { fetch, requests };
};

const deleter = (fetch: typeof globalThis.fetch) =>
  revenueCatCustomerDeleter({ apiKey: API_KEY, fetch, projectId: PROJECT_ID });

describe("revenueCat customer deletion", () => {
  it("deletes the User's customer once through API v2 with the key", async () => {
    const { fetch, requests } = fakeRevenueCat();

    await deleter(fetch)(USER_ID);

    expect(requests).toHaveLength(1);
    expect(requests[0]?.method).toBe("DELETE");
    expect(requests[0]?.url).toBe(
      `https://api.revenuecat.com/v2/projects/${PROJECT_ID}/customers/${USER_ID}`
    );
    expect(requests[0]?.headers.get("authorization")).toBe(`Bearer ${API_KEY}`);
  });

  it("escapes the User id in the path", async () => {
    const { fetch, requests } = fakeRevenueCat();

    await deleter(fetch)("user/../x");

    expect(requests[0]?.url).toBe(
      `https://api.revenuecat.com/v2/projects/${PROJECT_ID}/customers/user%2F..%2Fx`
    );
  });

  it.each([200, 202, 204])("counts a %i as done", async (status) => {
    const { fetch } = fakeRevenueCat(() =>
      Promise.resolve(new Response(null, { status }))
    );

    await expect(deleter(fetch)(USER_ID)).resolves.toBeUndefined();
  });

  it("counts a customer RevenueCat doesn't have (404) as done", async () => {
    const { fetch } = fakeRevenueCat(() =>
      Promise.resolve(
        Response.json(
          {
            message: "Customer not found.",
            object: "error",
            retryable: false,
            type: "resource_missing",
          },
          { status: 404 }
        )
      )
    );

    await expect(deleter(fetch)(USER_ID)).resolves.toBeUndefined();
  });

  it("counts a repeat as done, whether the deletion is still queued or finished", async () => {
    const answers = [
      Response.json({ id: USER_ID, object: "customer" }),
      Response.json({ id: USER_ID, object: "customer" }),
      Response.json({ type: "resource_missing" }, { status: 404 }),
    ];

    const { fetch, requests } = fakeRevenueCat(() =>
      Promise.resolve(answers.shift() ?? new Response(null, { status: 500 }))
    );

    const remove = deleter(fetch);

    await remove(USER_ID);
    await remove(USER_ID);
    await remove(USER_ID);

    expect(requests).toHaveLength(3);
  });

  it.each([400, 401, 403, 409, 422, 423, 429, 500, 503])(
    "fails on a %i without the key in the message",
    async (status) => {
      const { fetch } = fakeRevenueCat(() =>
        Promise.resolve(
          Response.json({ message: "nope", type: "error" }, { status })
        )
      );

      const deletion = deleter(fetch)(USER_ID);

      await expect(deletion).rejects.toThrow(`HTTP ${status}`);
      await expect(deletion).rejects.not.toThrow(API_KEY);
    }
  );

  it("fails on a network failure", async () => {
    const { fetch } = fakeRevenueCat(() =>
      Promise.reject(new TypeError("fetch failed"))
    );

    await expect(deleter(fetch)(USER_ID)).rejects.toThrow("fetch failed");
  });

  it.each([
    ["the key", { projectId: PROJECT_ID }, "REVENUECAT_CUSTOMER_DELETION_KEY"],
    ["the project id", { apiKey: API_KEY }, "REVENUECAT_PROJECT_ID"],
    [
      "an empty key",
      { apiKey: "", projectId: PROJECT_ID },
      "REVENUECAT_CUSTOMER_DELETION_KEY",
    ],
  ])("throws without %s and calls nothing", async (_, options, name) => {
    const { fetch, requests } = fakeRevenueCat();

    await expect(
      revenueCatCustomerDeleter({ ...options, fetch })(USER_ID)
    ).rejects.toThrow(`Missing ${name} environment variable`);
    expect(requests).toStrictEqual([]);
  });

  it("reads the key and project id from the environment", () => {
    expect(
      revenueCatConfig({
        REVENUECAT_CUSTOMER_DELETION_KEY: API_KEY,
        REVENUECAT_PROJECT_ID: PROJECT_ID,
        REVENUECAT_SECRET_KEY: OTHER_KEY,
      })
    ).toStrictEqual({ apiKey: API_KEY, projectId: PROJECT_ID });
  });
});
