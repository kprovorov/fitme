/**
 * The marketing screenshots' real Scene content
 * (`marketing/screenshots/content`), loaded for a test through the loader a
 * capture uses (`scripts/marketing-content.mjs`' `loadSceneContent`), in
 * every App language the run plan maps. That loader is an ES module the
 * tests' CommonJS can't import, so it runs in a Node process of its own. The
 * athlete's email is made up, as the run's secret would be.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";

import { z } from "zod";

/** The checkout's root, where the content and its loader are. */
// oxlint-disable-next-line unicorn/prefer-module -- Jest runs the tests as CommonJS, where `import.meta` is empty
const ROOT = path.resolve(__dirname, "../../..");

/** The athlete's email the content is loaded with: made up. */
export const TEST_ATHLETE_EMAIL = "athlete@example.com";

const loadedSchema = z.array(
  z.object({
    appLanguage: z.string(),
    content: z.unknown(),
    folder: z.string(),
    scene: z.string(),
  })
);

/** One Scene's content in one App language, with the folder it's captured in. */
export type LoadedSceneContent = z.infer<typeof loadedSchema>[number];

const script = (scenes: readonly string[]) => `
import { readFileSync } from "node:fs";
import { loadSceneContent } from "./scripts/marketing-content.mjs";
const scenes = ${JSON.stringify(scenes)};
const { languages } = JSON.parse(readFileSync("marketing/screenshots/selection.json", "utf8"));
const loaded = Object.entries(languages).flatMap(([appLanguage, { folder }]) =>
  scenes.map((scene) => ({
    appLanguage, folder, scene,
    content: loadSceneContent({ appLanguage, folder, scene }, { email: ${JSON.stringify(TEST_ATHLETE_EMAIL)} }),
  }))
);
process.stdout.write(JSON.stringify(loaded));
`;

/**
 * Loads `scenes`' content in every App language, and answers a lookup of one
 * Scene's in one App language, which throws for one it didn't load.
 */
export const loadMarketingContent = (scenes: readonly string[]) => {
  const loaded = loadedSchema.parse(
    JSON.parse(
      execFileSync(
        process.execPath,
        ["--input-type=module", "--eval", script(scenes)],
        { cwd: ROOT, encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 }
      )
    )
  );

  return {
    all: loaded,
    of: (scene: string, appLanguage: string): LoadedSceneContent => {
      const found = loaded.find(
        (entry) => entry.scene === scene && entry.appLanguage === appLanguage
      );

      if (!found) {
        throw new Error(`no ${scene} content in ${appLanguage}`);
      }

      return found;
    },
  };
};
