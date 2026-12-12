// Routines have no Cover any more (ADR 0030), so the MCP page must not promise
// one for a plan `create_plan` saves (FIT-1108). "Covers" as a verb ("Fitme MCP
// covers plan management") is fine; a cover as a thing is not.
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
