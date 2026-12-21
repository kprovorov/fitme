// Set by scripts/with-check-lock.sh, so a local Jest run never fans out over
// every core: a worker of this suite takes about 1 GB (FIT-1277). A turbo task
// (TURBO_HASH), CI's included, keeps the one worker jest-expo's preset gives it.
const workers = process.env.TURBO_HASH
  ? 0
  : Number(process.env.FITME_CHECK_WORKERS);

/** @type {import("jest").Config} */
const config = {
  ...(workers > 0 && { maxWorkers: workers }),
  moduleNameMapper: {
    "^react-native-nitro-modules$": "<rootDir>/test-utils/nitro-modules.ts",
  },
  preset: "jest-expo",
  setupFiles: ["<rootDir>/test-utils/setup.ts"],
  setupFilesAfterEnv: ["<rootDir>/test-utils/after-each.ts"],
  testPathIgnorePatterns: ["/node_modules/", "<rootDir>/metro/"],
  transformIgnorePatterns: [
    "node_modules/(?!((jest-)?react-native|@react-native(-community)?)|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@rn-primitives/.*|@sentry/.*|@formatjs/.*|native-base|react-native-svg|uniwind|mdast-.*|micromark.*|unist-.*|decode-named-character-reference|character-entities|devlop|markdown-table|longest-streak|zwitch|ccount|escape-string-regexp|eve/|@assistant-ui/.*|assistant-cloud/|assistant-stream/|ai/|@ai-sdk/.*|@workflow/.*|nanoid/|standard-navigation|zod/)",
  ],
};

export default config;
