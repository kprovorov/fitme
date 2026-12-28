import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
} from "@modelcontextprotocol/client";
import type { VersionNegotiationMode } from "@modelcontextprotocol/client";
import { decodeJwt } from "jose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { clerkDev, HeadlessOAuthProvider, startMcpServer } from "./clerk.js";
import type { ClerkDev, ClerkOAuthApp, ClerkTestUser } from "./clerk.js";
import { callError, callOk, pickExercises, planInput } from "./setup.js";
import type { PlanDetail, PlanSummary } from "./setup.js";

const secretKey = process.env.CLERK_DEV_SECRET_KEY;
const RESOURCE_METADATA = /resource_metadata="(?<url>[^"]+)"/u;

/**
 * The whole chain against the Clerk development instance and the local stack:
 * an MCP client over HTTP discovers Clerk from the server's 401, a
 * `+clerk_test` User signs in and consents, the client exchanges the code with
 * PKCE for a Clerk access token, and the user tools run as that User through
 * `asUser`, past RLS. Skipped without CLERK_DEV_SECRET_KEY.
 */
describe.skipIf(!secretKey)("clerk OAuth flow end to end", () => {
  let clerk: ClerkDev;
  let server: Awaited<ReturnType<typeof startMcpServer>>;
  let app: ClerkOAuthApp | undefined;
  const users: ClerkTestUser[] = [];
  const clients: Client[] = [];

  /**
   * Runs the OAuth flow for `user` and connects with the token it yields, on
   * 2026-07-28 (`auto`, tried first) or a version before it (`legacy`).
   */
  const signIn = async (user: ClerkTestUser, mode: VersionNegotiationMode) => {
    const newClient = () =>
      new Client(
        { name: "integration", version: "0.0.0" },
        { versionNegotiation: { mode } }
      );

    if (!app) {
      throw new Error("No OAuth application.");
    }

    const { redirectUri } = app;

    const provider = new HeadlessOAuthProvider(app, (url) =>
      clerk.authorize(url, user, redirectUri)
    );

    // The first connect hits the 401, discovers Clerk and runs the flow.
    const transport = new StreamableHTTPClientTransport(server.url, {
      authProvider: provider,
    });

    let error: unknown;

    try {
      await newClient().connect(transport);
    } catch (error_) {
      error = error_;
    }

    if (!(error instanceof UnauthorizedError)) {
      throw new TypeError("The first connect did not start OAuth.", {
        cause: error,
      });
    }

    if (!provider.callbackParams) {
      throw new Error("The OAuth flow returned no code.");
    }

    await transport.finishAuth(provider.callbackParams);

    const client = newClient();
    await client.connect(
      new StreamableHTTPClientTransport(server.url, { authProvider: provider })
    );
    clients.push(client);

    return { client, provider };
  };

  beforeAll(async () => {
    clerk = clerkDev(String(secretKey));
    // The server under test trusts the development instance and reaches the
    // stack through FITME_DATABASE_URL (set by the vitest config).
    process.env.CLERK_SECRET_KEY = secretKey;
    process.env.CLERK_PUBLISHABLE_KEY = await clerk.publishableKey();
    server = await startMcpServer();
    app = await clerk.createOAuthApp(
      new URL("/oauth/callback", server.url).href
    );
    // One at a time, each tracked as soon as it exists, so afterAll deletes
    // it even when the next one fails.
    users.push(
      await clerk.createUser("owner"),
      await clerk.createUser("other")
    );
  });

  afterAll(async () => {
    await Promise.allSettled(clients.map((client) => client.close()));

    // Clean up every Clerk object, even when one deletion fails.
    const cleanup = await Promise.allSettled([
      ...users.map((user) => clerk.deleteUser(user)),
      ...(app ? [clerk.deleteOAuthApp(app)] : []),
    ]);

    await server?.close();
    const failed = cleanup.filter((result) => result.status === "rejected");

    if (failed.length > 0) {
      throw new AggregateError(
        failed.map((result) => result.reason),
        "Failed to clean up Clerk test objects."
      );
    }
  });

  it("answers an unauthenticated request with a 401 pointing at the metadata", async () => {
    const response = await fetch(server.url, {
      body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/list" }),
      headers: {
        Accept: "application/json, text/event-stream",
        "Content-Type": "application/json",
      },
      method: "POST",
    });

    expect(response.status).toBe(401);

    const metadataUrl = response.headers
      .get("WWW-Authenticate")
      ?.match(RESOURCE_METADATA)?.groups?.url;

    expect(metadataUrl).toBe(
      new URL("/.well-known/oauth-protected-resource", server.url).href
    );
    const metadataResponse = await fetch(String(metadataUrl));
    const metadata = await metadataResponse.json();
    expect(metadata).toMatchObject({
      authorization_servers: [await clerk.frontendApiUrl()],
      resource: server.url.href,
    });
  });

  it("gets a Clerk access token through the PKCE flow and calls user tools", async () => {
    const [owner, other] = users;

    if (!(owner && other)) {
      throw new Error("The OAuth test users were not created.");
    }

    const { client, provider } = await signIn(owner, "auto");

    const accessToken = provider.tokens()?.access_token;
    expect({
      authorizationOrigin: provider.authorizationUrl?.origin,
      challengeMethod: provider.authorizationUrl?.searchParams.get(
        "code_challenge_method"
      ),
      hasAccessToken: Boolean(accessToken),
    }).toStrictEqual({
      authorizationOrigin: new URL(await clerk.frontendApiUrl()).origin,
      challengeMethod: "S256",
      hasAccessToken: true,
    });
    expect(decodeJwt(String(accessToken)).sub).toBe(owner.id);

    await expect(
      callOk<PlanSummary[]>(client, "list_plans")
    ).resolves.toStrictEqual([]);

    const plan = await callOk<PlanDetail>(
      client,
      "create_plan",
      planInput(await pickExercises(client), "OAuth plan")
    );

    const plans = await callOk<PlanSummary[]>(client, "list_plans");
    expect(plans.map(({ id }) => id)).toStrictEqual([plan.id]);

    const { client: otherClient } = await signIn(other, "legacy");
    const otherPlans = await callOk<PlanSummary[]>(otherClient, "list_plans");
    await callError(otherClient, "get_plan", { planId: plan.id });
    // The whole flow ran on both kinds of client
    expect({
      otherPlans,
      versions: [client, otherClient].map((signedIn) =>
        signedIn.getNegotiatedProtocolVersion()
      ),
    }).toStrictEqual({
      otherPlans: [],
      versions: ["2026-07-28", "2025-11-25"],
    });
  });
});
