import { defineConfig } from "vitest/config";

// Set by scripts/with-check-lock.sh only. The agent box is often busy enough to
// run a test several times slower, so one gets 20 s there; CI keeps vitest's
// 5 s, which still catch a slow test (FIT-1400). A test's own timeout wins.
const isLocalCheck = Number(process.env.FITME_CHECK_WORKERS) > 0;

export default defineConfig({
  test: {
    ...(isLocalCheck && { testTimeout: 20_000 }),
    include: ["test/**/*.test.ts"],
    // vitest 4+ restoreMocks only restores vi.spyOn spies; mockReset also
    // resets every vi.fn to its original implementation, as restoreMocks did in 3
    mockReset: true,
    restoreMocks: true,
  },
});
