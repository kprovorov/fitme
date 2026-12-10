import { routeAuth } from "eve/channels/auth";
import { eveChannel } from "eve/channels/eve";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  accountDeletionReset,
  accountDeletionSessionAccess,
} from "../agent/lib/reset-auth";

// eve keeps a channel's config to itself, so the real eveChannel is watched
// here, for the check that Arnold's channel takes the reset's session access.
vi.mock(import("eve/channels/eve"), async (importOriginal) => {
  const actual = await importOriginal();

  return {
    ...actual,
    eveChannel: vi.fn<typeof actual.eveChannel>(actual.eveChannel),
  };
});

const SECRET = "reset-secret-0123456789abcdef0123456789abcdef";

const request = (
  authorization: string | undefined,
  path: string,
  method = "POST"
) =>
  new Request(`http://arnold.test${path}`, {
    headers:
      authorization !== undefined && authorization !== ""
        ? { authorization }
        : {},
    method,
  });

const auth = accountDeletionReset({ secret: () => SECRET });

const resetWith = async (secret: string) =>
  await routeAuth(
    request(`Bearer ${secret}`, "/eve/v1/session/wrun_alice/reset"),
    accountDeletionReset()
  );

describe("account deletion reset authentication", () => {
  it("lets the reset secret reset a session as a service principal", async () => {
    const result = await routeAuth(
      request(`Bearer ${SECRET}`, "/eve/v1/session/wrun_alice/reset"),
      auth
    );

    expect(result).not.toBeInstanceOf(Response);
    expect(result).toMatchObject({
      principalId: "account-deletion",
      principalType: "service",
    });
  });

  it.each([
    ["POST", "/eve/v1/session"],
    ["POST", "/eve/v1/session/wrun_alice"],
    ["GET", "/eve/v1/session/wrun_alice/stream"],
    ["POST", "/eve/v1/session/wrun_alice/clear"],
    ["GET", "/eve/v1/info"],
    ["GET", "/eve/v1/session/wrun_alice/reset"],
  ])("refuses the reset secret on %s %s", async (method, path) => {
    const result = await routeAuth(
      request(`Bearer ${SECRET}`, path, method),
      auth
    );

    expect(result).toMatchObject({ status: 403 });
  });

  it("answers 401 for a wrong secret", async () => {
    const result = await routeAuth(
      request("Bearer not-the-secret", "/eve/v1/session/wrun_alice/reset"),
      auth
    );

    expect(result).toMatchObject({ status: 401 });
  });

  it("accepts nothing when the secret is unset", async () => {
    const unconfigured = accountDeletionReset({ secret: () => undefined });

    const result = await routeAuth(
      request(`Bearer ${SECRET}`, "/eve/v1/session/wrun_alice/reset"),
      unconfigured
    );

    expect(result).toMatchObject({ status: 401 });
  });

  it("accepts nothing when the secret is too short to be one", async () => {
    const weak = accountDeletionReset({ secret: () => "short" });

    const result = await routeAuth(
      request("Bearer short", "/eve/v1/session/wrun_alice/reset"),
      weak
    );

    expect(result).toMatchObject({ status: 401 });
  });
});

// Since eve 1.10 a session's routes serve only its members (whoever created
// it), so the reset secret, which never creates a session, needs
// `sessionAccess` to reach the reset route of a User's session; without it eve
// answers 409 session_not_active, which apps/webhooks reads as already ended.
describe("account deletion's access to a User's session", () => {
  const resetCaller = {
    attributes: {},
    authenticator: "account-deletion",
    principalId: "account-deletion",
    principalType: "service",
  } as const;

  const accessTo = async (
    caller: Parameters<typeof accountDeletionSessionAccess>[0],
    path: string,
    method = "POST"
  ) =>
    await accountDeletionSessionAccess(caller, {
      request: request(`Bearer ${SECRET}`, path, method),
      sessionId: "wrun_alice",
    });

  it("is admitted to a session it didn't create on the reset route", async () => {
    const result = await routeAuth(
      request(`Bearer ${SECRET}`, "/eve/v1/session/wrun_alice/reset"),
      auth
    );

    expect(result).not.toBeInstanceOf(Response);

    if (result instanceof Response) {
      return;
    }

    await expect(
      accessTo(result, "/eve/v1/session/wrun_alice/reset")
    ).resolves.toBeTruthy();
  });

  it.each([
    ["POST", "/eve/v1/session/wrun_alice"],
    ["GET", "/eve/v1/session/wrun_alice/stream"],
    ["POST", "/eve/v1/session/wrun_alice/clear"],
    ["GET", "/eve/v1/session/wrun_alice/reset"],
  ])("admits it nowhere else (%s %s)", async (method, path) => {
    await expect(accessTo(resetCaller, path, method)).resolves.toBeFalsy();
  });

  it.each([
    [
      "a Clerk User",
      {
        attributes: {},
        authenticator: "clerk",
        principalId: "user_bob",
        principalType: "user",
      },
    ],
    [
      "another service",
      { ...resetCaller, authenticator: "oidc", principalId: "other" },
    ],
    [
      "the reset id under another authenticator",
      { ...resetCaller, authenticator: "clerk" },
    ],
  ] as const)("admits no other caller: %s", async (_name, caller) => {
    await expect(
      accessTo(caller, "/eve/v1/session/wrun_alice/reset")
    ).resolves.toBeFalsy();
  });

  it("is the channel's session access", async () => {
    await import("../agent/channels/eve");

    expect(vi.mocked(eveChannel)).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionAccess: accountDeletionSessionAccess,
      })
    );
  });
});

describe("accountDeletionReset's secret from the environment", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("accepts ARNOLD_RESET_SECRET", async () => {
    vi.stubEnv("ARNOLD_RESET_SECRET", SECRET);
    vi.stubEnv("COACH_RESET_SECRET", `old-${SECRET}`);

    await expect(resetWith(SECRET)).resolves.toMatchObject({
      principalId: "account-deletion",
    });
    await expect(resetWith(`old-${SECRET}`)).resolves.toMatchObject({
      status: 401,
    });
  });

  it("ignores the pre-rename COACH_RESET_SECRET", async () => {
    vi.stubEnv("ARNOLD_RESET_SECRET", "");
    vi.stubEnv("COACH_RESET_SECRET", SECRET);

    await expect(resetWith(SECRET)).resolves.toMatchObject({ status: 401 });
  });
});
