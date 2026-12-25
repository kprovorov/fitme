// The training is a workout (ADR 0036, FIT-1369): no page, image description
// or line of llms.txt calls it a session. Only the published blog posts keep
// their wording. What's left is a session of another kind, or a name the site
// doesn't choose, each listed here.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

const siteDir = path.join(import.meta.dirname, "..");

const sourceFiles = [
  ...["app", "components", "lib"].flatMap((dir) =>
    readdirSync(path.join(siteDir, dir), { recursive: true })
      .map(String)
      .filter((file) => /\.(?:alt\.txt|mdx|ts|tsx)$/u.test(file))
      .map((file) => path.join(dir, file))
  ),
  path.join("public", "llms.txt"),
];

const mcpPage = path.join("app", "mcp", "page.tsx");
const privacyPage = path.join("app", "privacy", "page.mdx");

const OTHER_SESSIONS = [
  // A terminal session of Claude Code
  { file: path.join("lib", "mcp.ts"), text: "outside a Claude Code session" },
  // A tool's earlier name, served until ChatGPT approves the new ones
  { file: mcpPage, text: "start_workout_session" },
  // The visit PostHog replays
  { file: privacyPage, text: "It also records Your session: a replay" },
  { file: privacyPage, text: "and records no session. Your visit" },
  { file: privacyPage, text: "identifier and session recording" },
  // The image's file name (marketing/screenshots/README.md)
  {
    file: path.join("components", "home", "every-set-counts.tsx"),
    text: "session-logging.png",
  },
];

const read = (file: string) => readFileSync(path.join(siteDir, file), "utf-8");

void test("no page but the blog calls the training a session", () => {
  const lines = sourceFiles.flatMap((file) => {
    let source = read(file);

    for (const other of OTHER_SESSIONS) {
      if (other.file === file) {
        source = source.replaceAll(other.text, "");
      }
    }

    return source
      .split("\n")
      .filter((line) => /session/iu.test(line))
      .map((line) => `${file}: ${line.trim()}`);
  });

  assert.deepEqual(lines, []);
});

void test("every other session listed here is still on the site", () => {
  assert.deepEqual(
    OTHER_SESSIONS.filter(({ file, text }) => !read(file).includes(text)),
    []
  );
});
