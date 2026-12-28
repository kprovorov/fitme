// The MCP page sends `MCP Setup Code Copied` from its copy buttons and
// `MCP Setup Client Selected` from its setup tabs (FIT-1057). The typecheck
// holds every `block` and `client` to the tracking plan; this holds that no
// copy button bypasses `CodeBlock`, and that the plan lists exactly the setup
// tabs and the snippets the page has, so no id in it is dead and none missing.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

const siteDir = path.join(import.meta.dirname, "..");
const sourceDirs = ["app", "components", "lib"];
const sourceFile = /\.(?:ts|tsx)$/u;

const sourceFiles = sourceDirs.flatMap((dir) =>
  readdirSync(path.join(siteDir, dir), { recursive: true })
    .map(String)
    .filter((file) => sourceFile.test(file))
    .map((file) => path.join(dir, file))
);

const read = (file: string) => readFileSync(path.join(siteDir, file), "utf-8");

const plan = read(path.join("lib", "analytics.ts"));

const unionOf = (name: string) => {
  const union = new RegExp(`type ${name} =([^;]+);`, "u").exec(plan)?.[1];

  assert.ok(union, `lib/analytics.ts has no ${name}`);

  return [...union.matchAll(/"([a-z_-]+)"/gu)]
    .map(([, value]) => value)
    .toSorted();
};

const unique = (values: string[]) => [...new Set(values)].toSorted();

void test("only the copy buttons write to the clipboard", () => {
  // The MCP page's CodeBlock and a Creator's page's code (FIT-1221), each
  // sending its own event once the copy has landed
  assert.deepEqual(
    sourceFiles.filter((file) => /navigator\.clipboard/u.test(read(file))),
    [
      path.join("components", "creators", "code-copy.tsx"),
      path.join("components", "mcp", "code-block.tsx"),
    ]
  );
});

void test("the tracking plan's clients are exactly the setup tabs", () => {
  const tabs = [
    ...read(path.join("lib", "mcp.ts")).matchAll(/^ {4}id: "([a-z-]+)",$/gmu),
  ].map(([, id]) => id);

  assert.ok(tabs.length > 0);
  assert.deepEqual(unique(tabs), tabs.toSorted(), "a setup tab id repeats");
  assert.deepEqual(unionOf("McpSetupClient"), tabs.toSorted());
});

void test("the tracking plan's blocks are exactly the page's snippets", () => {
  // scrollIntoView's `block` is a scroll position, not a snippet
  const blocks = sourceFiles.flatMap((file) =>
    [
      ...read(file).matchAll(
        /(?<!scrollIntoView\(\{ )\bblock(?:: |=\{?)["']([a-z_]+)["']/gu
      ),
    ].map(([, block]) => block)
  );

  assert.ok(blocks.length > 0);
  assert.deepEqual(unionOf("McpCodeBlock"), unique(blocks));
});
