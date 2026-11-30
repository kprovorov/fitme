import { beforeEach, describe, expect, it, jest } from "@jest/globals";

import type { resolveBackendUrl } from "~/lib/backend-url";

const TUNNEL = "https://fitme-agent.on.expo.app";

let mockBundleOrigin: string | null = TUNNEL;

jest.mock("expo/internal/bundle-origin", () => ({
  getBundleOrigin: () => mockBundleOrigin,
}));

/**
 * The resolver as loaded fresh, over the stand-in bundle origin: the shared
 * setup loads `~/lib/public-api` before this file's mocks are registered,
 * which already holds a copy bound to the real one.
 */
const load = (): typeof resolveBackendUrl => {
  let loaded: typeof resolveBackendUrl | undefined;

  jest.isolateModules(() => {
    loaded =
      jest.requireActual<typeof import("~/lib/backend-url")>(
        "~/lib/backend-url"
      ).resolveBackendUrl;
  });

  if (!loaded) {
    throw new Error("~/lib/backend-url didn't load");
  }

  return loaded;
};

describe("resolveBackendUrl", () => {
  beforeEach(() => {
    mockBundleOrigin = TUNNEL;
  });

  it("keeps an origin as it is, without its trailing slash", () => {
    const resolve = load();

    expect(resolve("http://localhost:3003/")).toBe("http://localhost:3003");
    expect(resolve("https://api.fitmeproject.com")).toBe(
      "https://api.fitmeproject.com"
    );
  });

  it("is empty when unset or blank", () => {
    const resolve = load();

    expect(resolve(undefined)).toBe("");
    expect(resolve("  ")).toBe("");
  });

  it("resolves a path against the origin the bundle came from", () => {
    const resolve = load();

    expect(resolve("/__backend/api")).toBe(`${TUNNEL}/__backend/api`);
    expect(resolve("/__backend/arnold/")).toBe(`${TUNNEL}/__backend/arnold`);
  });

  it("reads a path as unset when the bundle wasn't served over HTTP", () => {
    mockBundleOrigin = null;
    const resolve = load();

    expect(resolve("/__backend/api")).toBe("");
  });
});
