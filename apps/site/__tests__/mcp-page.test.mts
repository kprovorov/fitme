// Routines have no Cover any more (ADR 0030), so the MCP page must not promise
// one for a plan `create_plan` saves (FIT-1108). "Covers" as a verb ("Fitme MCP
// covers plan management") is fine; a cover as a thing is not. And every tool
// the guide names is one the MCP server registers, under its new name where it
// has two (ADR 0036, FIT-1369).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

const siteDir = path.join(import.meta.dirname, "..");

const pageFiles = [
  path.join("app", "mcp", "page.tsx"),
  path.join("lib", "mcp.ts"),
  ...readdirSync(path.join(siteDir, "components", "mcp"), { recursive: true })
    .map(String)
    .filter((file) => /\.(?:ts|tsx)$/u.test(file))
    .map((file) => path.join("components", "mcp", file)),
];

const coverNoun = /\bcover(?: photo| image)?\b/iu;

void test("the MCP page promises no cover", () => {
  assert.deepEqual(
    pageFiles.filter((file) =>
      coverNoun.test(readFileSync(path.join(siteDir, file), "utf-8"))
    ),
    []
  );
});

void test("create_plan still says the plan becomes active and appears in the app", () => {
  const mcp = readFileSync(path.join(siteDir, "lib", "mcp.ts"), "utf-8");

  const createPlan = /description:\s*"([^"]+)",\s*name: "create_plan"/u.exec(
    mcp
  )?.[1];

  assert.ok(createPlan, "lib/mcp.ts has no create_plan entry");
  assert.match(createPlan, /becomes active/u);
  assert.match(createPlan, /appears in the app/u);
});

// The guide's `tools` entries, and the first word of each line of its flow
const guide = readFileSync(path.join(siteDir, "lib", "mcp.ts"), "utf-8");
const [, toolGroups = ""] = guide.split("export const mcpToolGroups");

const listedTools = [
  ...(toolGroups.split("export const mcpToolCount")[0] ?? "").matchAll(
    /\bname: "([a-z_]+)"/gu
  ),
].map(([, name]) => name);

const flow = /export const mcpFlow = `([^`]+)`/u.exec(guide)?.[1] ?? "";
const flowTools = flow.split("\n").map((line) => line.split(" ")[0]);

const toolsDir = path.join(siteDir, "..", "mcp", "src", "tools");

const serverTools = new Set(
  readdirSync(toolsDir)
    .filter((file) => file.endsWith(".ts"))
    .flatMap((file) => [
      // `registerTool("get_plan", …)`, or the set note's two names, handed to
      // the function that registers either
      ...readFileSync(path.join(toolsDir, file), "utf-8").matchAll(
        /(?:registerTool\(\s*|^ {4}name: )"([a-z_]+)"/gmu
      ),
    ])
    .map(([, name]) => name)
);

void test("every tool the guide names exists on the MCP server", () => {
  assert.ok(listedTools.length > 0, "the guide lists no tool");
  assert.ok(flowTools.length > 0, "the guide has no example flow");
  assert.deepEqual(
    listedTools.filter((name) => !serverTools.has(name)),
    []
  );
  assert.deepEqual(
    flowTools.filter((name) => !listedTools.includes(name)),
    []
  );
});

void test("the guide lists every tool of the MCP server once, by its new name", () => {
  assert.deepEqual(
    listedTools.toSorted(),
    [...serverTools]
      .filter((name) => !name.includes("workout_session"))
      .toSorted()
  );
});

void test("the guide says the earlier names still work for as long as they do", () => {
  assert.equal(
    /earlier names\s+still work for now/iu.test(
      readFileSync(path.join(siteDir, "app", "mcp", "page.tsx"), "utf-8")
    ),
    [...serverTools].some((name) => name.includes("workout_session"))
  );
});
