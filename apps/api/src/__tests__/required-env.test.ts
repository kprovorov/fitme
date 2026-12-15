import { reportMissingEnv } from "@fitme/observability/node";
import { describe, expect, it, vi } from "vitest";

import { REQUIRED_ENV } from "../required-env";

describe("required environment variables", () => {
  it("reports one error per variable on a production instance missing them all", async () => {
    const report = vi.fn<() => Promise<void>>(() => Promise.resolve());

    const missing = await reportMissingEnv(REQUIRED_ENV, {
      env: { VERCEL_ENV: "production" },
      report,
    });

    expect(missing).toStrictEqual([
      "CLERK_JWT_KEY",
      "FITME_DATABASE_URL",
      "BLOB_STORE_ID",
      "SUPABASE_URL",
      "WINWINKIT_API_KEY",
      "CLERK_SECRET_KEY",
    ]);
    expect(report).toHaveBeenCalledTimes(missing.length);
  });
});
