import { fileURLToPath } from "node:url";

// Set by scripts/with-check-lock.sh only, so CI keeps Jest's defaults. Unbounded,
// this suite's workers fan out over every core and each grows to 2 GB, which
// fills the agent box's swap (FIT-1277): cap their count, and restart one that
// holds more than the limit after a test file. A turbo task (TURBO_HASH) keeps
// the one worker jest-expo's preset gives it. The limit is on the heap a file
// leaves behind, not a cap: the largest file (arnold-plan-proposal-card) needs
// over 800 MB by itself, so it has to start in a nearly empty worker for the
// process to stay around 1 GB (FIT-1276). A busy box also runs a test several
// times slower, so one gets 20 s there instead of Jest's 5 (FIT-1400); CI's 5
// still catch a slow test, and a test's own timeout wins over both.
const checkWorkers = Number(process.env.FITME_CHECK_WORKERS);
const isLocalCheck = checkWorkers > 0;

/** @type {import("jest").Config} */
const config = {
  ...(isLocalCheck && { testTimeout: 20_000, workerIdleMemoryLimit: "256MB" }),
  ...(isLocalCheck && !process.env.TURBO_HASH && { maxWorkers: checkWorkers }),
  moduleNameMapper: {
    "^react-native-nitro-modules$": "<rootDir>/test-utils/nitro-modules.ts",
    // Its exports name an `import` condition alone, and Jest asks for `require`
    "^remend$": fileURLToPath(import.meta.resolve("remend")),
  },
  preset: "jest-expo",
  setupFiles: ["<rootDir>/test-utils/setup.ts"],
  setupFilesAfterEnv: ["<rootDir>/test-utils/after-each.ts"],
  testPathIgnorePatterns: ["/node_modules/", "<rootDir>/metro/"],
  transformIgnorePatterns: [
    "node_modules/(?!((jest-)?react-native|@react-native(-community)?)|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@rn-primitives/.*|@sentry/.*|@formatjs/.*|native-base|react-native-svg|uniwind|mdast-.*|micromark.*|unist-.*|decode-named-character-reference|character-entities|devlop|markdown-table|longest-streak|zwitch|ccount|escape-string-regexp|eve/|@assistant-ui/.*|assistant-cloud/|assistant-stream/|ai/|@ai-sdk/.*|@workflow/.*|nanoid/|remend/|standard-navigation|zod/)",
  ],
};

export default config;
