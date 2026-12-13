import { once } from "node:events";
import http from "node:http";

import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";

import { CAPTURE_PATHS } from "~/capture/contract";
import type { CaptureStartup } from "~/capture/contract";
import { startFixtureServer } from "~/capture/server/fixture-server";
import type { FixtureServer } from "~/capture/server/fixture-server";
import { captureScenes } from "~/capture/server/scenes";
import { FAKE_SESSION_TOKEN } from "~/test-utils/fake-identity";
import { fakePublicApi } from "~/test-utils/fake-public-api";

const AS_USER = { Authorization: `Bearer ${FAKE_SESSION_TOKEN}` };

let server: FixtureServer;

beforeEach(async () => {
  server = await startFixtureServer({ port: 0, scenes: captureScenes });
});

afterEach(async () => {
  await server.close();
});

interface Init {
  readonly body?: string;
  readonly headers?: Record<string, string>;
  readonly method?: string;
}

/**
 * A request to the server through Node's own client: Jest's `fetch` is
 * Expo's, which doesn't reach a real socket.
 */
const request = async (path: string, { body, headers, method }: Init = {}) => {
  const sent = http.request(`${server.origin}${path}`, { headers, method });
  sent.end(body);
  const [response] = await once(sent, "response");
  // SAFETY: `once` answers the event's arguments; "response" has one.
  const incoming = response as http.IncomingMessage;
  const chunks: Buffer[] = [];

  for await (const chunk of incoming) {
    chunks.push(Buffer.from(chunk));
  }

  const text = Buffer.concat(chunks).toString("utf-8");

  return {
    headers: { get: (name: string) => incoming.headers[name] },
    json: (): unknown => JSON.parse(text),
    status: incoming.statusCode,
  };
};

type Reply = Awaited<ReturnType<typeof request>>;

const statusOf = async (path: string, init: Init = {}) => {
  const response = await request(path, init);

  return response.status;
};

const pickScene = async (scene: string) =>
  await request(CAPTURE_PATHS.scene, {
    body: JSON.stringify({ scene }),
    method: "POST",
  });

const startupOf = (response: Reply) =>
  // SAFETY: the server's own startup record, checked field by field below.
  response.json() as CaptureStartup;

/** The startup record of a pick, which answers it beside its expectation. */
const pickedStartupOf = (response: Reply) =>
  // SAFETY: the server's own pick, its startup record checked below.
  (response.json() as { startup: CaptureStartup }).startup;

describe("the fixture server", () => {
  it("serves no Scene until the runner picks one", async () => {
    await expect(statusOf(CAPTURE_PATHS.startup)).resolves.toBe(409);
    const unknown = await pickScene("no-such-scene");
    expect(unknown.status).toBe(400);
  });

  it("hands the app the Scene's startup record, its URLs on loopback", async () => {
    const picked = pickedStartupOf(await pickScene("smoke"));
    const read = startupOf(await request(CAPTURE_PATHS.startup));

    expect(read).toEqual(picked);
    expect(read).toMatchObject({
      launch: 1,
      pro: "renewing",
      route: "/profile",
      scene: "smoke",
      user: { firstName: "Sam", lastName: "Capture" },
    });
    expect(read.user.imageUrl).toBe(
      `${server.origin}/capture/media/profile-photo.png`
    );
    expect(server.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/u);

    const photo = await request(new URL(read.user.imageUrl).pathname);
    expect(photo.status).toBe(200);
    expect(photo.headers.get("content-type")).toBe("image/png");
  });

  it("answers the minimum version read and the User's own rows", async () => {
    await pickScene("smoke");

    const config = await request("/v1/client-config");
    expect(config.json()).toEqual({
      data: { minimumVersion: { android: null, ios: null, web: null } },
    });

    const profile = await request("/v1/profile", { headers: AS_USER });
    expect(profile.json()).toMatchObject({
      data: { measurement_system: "metric", weight: 80 },
    });

    await expect(statusOf("/v1/profile")).resolves.toBe(401);
  });

  it("serves the Scene's Exercises with their thumbnails on loopback", async () => {
    await pickScene("smoke");

    const listed = await request("/v1/exercises", { headers: AS_USER });

    // SAFETY: the fake Public API's answer to `GET /v1/exercises`.
    const { data } = listed.json() as {
      data: { name: string; thumbnail_url: string }[];
    };

    expect(data.map(({ name }) => name)).toEqual([
      "Example Press",
      "Example Row",
      "Example Squat",
    ]);

    const [first] = data;
    expect(first?.thumbnail_url.startsWith(server.origin)).toBe(true);

    const thumbnail = await request(
      `${new URL(first?.thumbnail_url ?? "").pathname}?width=96&height=96`
    );

    expect(thumbnail.status).toBe(200);
    expect(thumbnail.headers.get("content-type")).toBe("image/png");
  });

  it("starts every row over when the Scene is picked again", async () => {
    await pickScene("smoke");
    await request("/v1/profile", {
      body: JSON.stringify({ measurement_system: "us" }),
      headers: { ...AS_USER, "Content-Type": "application/json" },
      method: "PATCH",
    });

    const second = pickedStartupOf(await pickScene("smoke"));
    const profile = await request("/v1/profile", { headers: AS_USER });

    expect(second.launch).toBe(2);
    expect(profile.json()).toMatchObject({
      data: { measurement_system: "metric", weight: 80 },
    });
  });

  it("records what no fixture answers, by path alone", async () => {
    await pickScene("smoke");

    await expect(statusOf("/arnold/eve/v1/session?q=secret")).resolves.toBe(
      404
    );
    await expect(statusOf("/capture/media/nothing.png")).resolves.toBe(404);
    // A `/v1` route the fake Public API doesn't implement: its 501.
    await expect(
      statusOf("/v1/not-a-route", { headers: AS_USER })
    ).resolves.toBe(501);
    // The fake keeps it for a screen test to fail on; this one has seen it.
    fakePublicApi.reset();

    const unexpected = server
      .ledger()
      .requests.filter(({ expected }) => !expected)
      .map(({ path, status }) => `${path} ${status}`);

    expect(unexpected).toEqual([
      "/arnold/eve/v1/session 404",
      "/capture/media/nothing.png 404",
      "/v1/not-a-route 501",
    ]);
  });

  it("keeps the app's reports with their launch, refusing a malformed one", async () => {
    await pickScene("smoke");

    const sent = await request(CAPTURE_PATHS.report, {
      body: JSON.stringify({ kind: "blocked", url: "https://example.com/x" }),
      method: "POST",
    });

    const malformed = await request(CAPTURE_PATHS.report, {
      body: JSON.stringify({ kind: "blocked" }),
      method: "POST",
    });

    expect(sent.status).toBe(204);
    expect(malformed.status).toBe(400);
    expect(server.ledger().reports).toEqual([
      { kind: "blocked", launch: 1, url: "https://example.com/x" },
    ]);
  });

  it("leaves the runner's own requests out of the ledger", async () => {
    await pickScene("smoke");
    await request(CAPTURE_PATHS.ledger);

    expect(server.ledger().requests).toEqual([]);
  });
});
