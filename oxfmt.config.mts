import { defineConfig } from "oxfmt";
import ultracite from "ultracite/oxfmt";

export default defineConfig({
  ...ultracite,
  ignorePatterns: [
    ...(ultracite.ignorePatterns ?? []),
    // Vendored from Clerk's skills (skills-lock.json): `npx skills update`
    // rewrites it, so it keeps Clerk's own formatting.
    ".agents/skills/clerk-orgs/SKILL.md",
  ],
  overrides: [
    {
      files: ["**/*.test.{ts,tsx}"],
      options: { sortTailwindcss: false },
    },
  ],
});
