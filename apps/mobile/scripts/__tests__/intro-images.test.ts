import crypto from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { appLanguages } from "@fitme/core";
import { describe, expect, it } from "@jest/globals";

import { introImages } from "~/assets/intro/images";
import manifest from "~/assets/intro/manifest.json";
import { INTRO_SCENES, introImage } from "~/lib/intro-images";
import {
  introImagePath,
  introImageProblems,
  INTRO_IMAGES_COMMAND,
} from "~/scripts/intro-images-check";
import type { IntroManifestEntry } from "~/scripts/intro-images-check";

import selection from "../../../../marketing/screenshots/selection.json";

// Jest runs in the app's own directory.
const WORKSPACE_ROOT = path.join(process.cwd(), "..", "..");

/** About 5 MB: what the intro's images may add to the app (45 of them so far). */
const MAX_TOTAL_BYTES = 5_000_000;

const sha256 = (bytes: Uint8Array) =>
  crypto.createHash("sha256").update(bytes).digest("hex");

const bytesOf = (text: string) => new TextEncoder().encode(text);

/** A made-up workspace of one App language with two Scenes, all current. */
const fixture = () => {
  const files = new Map<string, Uint8Array>();
  const entries: IntroManifestEntry[] = [];
  const lookup: Record<string, Record<string, number>> = {};

  for (const appLanguage of ["en", "uk"]) {
    lookup[appLanguage] = {};

    for (const scene of ["bench-press", "plan-detail"]) {
      const image = introImagePath(appLanguage, scene);
      const source = `marketing/screenshots/framed/${appLanguage}/${scene}.png`;

      files.set(image, bytesOf(`image ${appLanguage} ${scene}`));
      files.set(source, bytesOf(`screenshot ${appLanguage} ${scene}`));
      lookup[appLanguage][scene] = entries.length;
      entries.push({
        appLanguage,
        image,
        scene,
        sha256: sha256(bytesOf(`image ${appLanguage} ${scene}`)),
        source,
        sourceSha256: sha256(bytesOf(`screenshot ${appLanguage} ${scene}`)),
      });
    }
  }

  return {
    check: (appLanguageList = ["en", "uk"]) =>
      introImageProblems({
        appLanguages: appLanguageList,
        lookup,
        manifest: entries,
        readFile: (file) => files.get(file),
        scenes: ["bench-press", "plan-detail"],
        screenshotFolders: { en: "en", uk: "uk" },
      }),
    entries,
    files,
    lookup,
  };
};

describe("the intro images' check", () => {
  it("passes when every App language has every image, made from the screenshot as it is", () => {
    expect(fixture().check()).toEqual([]);
  });

  it("fails for an App language with no images, naming the image and the command", () => {
    const { check, entries, lookup } = fixture();

    entries.splice(
      entries.findIndex(
        ({ appLanguage, scene }) =>
          appLanguage === "uk" && scene === "plan-detail"
      ),
      1
    );
    delete lookup.uk?.["plan-detail"];

    expect(check()).toEqual([
      `apps/mobile/assets/intro/uk/plan-detail.webp: the App language "uk" has no plan-detail image. Run \`${INTRO_IMAGES_COMMAND}\`.`,
    ]);
  });

  it("fails for a new App language without images", () => {
    expect(fixture().check(["en", "uk", "sv"])).toEqual([
      `apps/mobile/assets/intro/sv/bench-press.webp: the App language "sv" has no bench-press image. marketing/screenshots/selection.json has no screenshots for it: capture them, then run \`${INTRO_IMAGES_COMMAND}\`.`,
      `apps/mobile/assets/intro/sv/plan-detail.webp: the App language "sv" has no plan-detail image. marketing/screenshots/selection.json has no screenshots for it: capture them, then run \`${INTRO_IMAGES_COMMAND}\`.`,
    ]);
  });

  it("fails for an image made from an older marketing screenshot", () => {
    const { check, files } = fixture();

    files.set(
      "marketing/screenshots/framed/en/bench-press.png",
      bytesOf("a refreshed screenshot")
    );

    expect(check()).toEqual([
      `apps/mobile/assets/intro/en/bench-press.webp: it was made from an older marketing/screenshots/framed/en/bench-press.png. Run \`${INTRO_IMAGES_COMMAND}\`.`,
    ]);
  });

  it("fails for an image file that's gone or isn't the one the script made", () => {
    const { check, files } = fixture();

    files.delete(introImagePath("en", "bench-press"));
    files.set(introImagePath("uk", "bench-press"), bytesOf("edited by hand"));

    expect(check()).toEqual([
      `apps/mobile/assets/intro/en/bench-press.webp: the file is missing. Run \`${INTRO_IMAGES_COMMAND}\`.`,
      `apps/mobile/assets/intro/uk/bench-press.webp: it isn't the image the script made. Run \`${INTRO_IMAGES_COMMAND}\`.`,
    ]);
  });

  it("fails for a screenshot that's gone, and for an image of a language that isn't one", () => {
    const { check, files } = fixture();

    files.delete("marketing/screenshots/framed/uk/plan-detail.png");

    expect(check(["en"])).toEqual([
      `apps/mobile/assets/intro/uk/bench-press.webp: "uk" isn't an App language. Run \`${INTRO_IMAGES_COMMAND}\`.`,
      `apps/mobile/assets/intro/uk/plan-detail.webp: "uk" isn't an App language. Run \`${INTRO_IMAGES_COMMAND}\`.`,
    ]);
    expect(check()).toEqual([
      `apps/mobile/assets/intro/uk/plan-detail.webp: its marketing screenshot marketing/screenshots/framed/uk/plan-detail.png is gone. Run \`${INTRO_IMAGES_COMMAND}\`.`,
    ]);
  });

  it("fails for an image made from another folder than selection.json names", () => {
    const { check, entries, files } = fixture();

    const entry = entries.find(
      ({ appLanguage, scene }) =>
        appLanguage === "en" && scene === "bench-press"
    );

    if (entry) {
      entry.source = "marketing/screenshots/framed/en-old/bench-press.png";
      files.set(entry.source, bytesOf("an old folder's screenshot"));
      entry.sourceSha256 = sha256(bytesOf("an old folder's screenshot"));
    }

    expect(check()).toEqual([
      `apps/mobile/assets/intro/en/bench-press.webp: it was made from marketing/screenshots/framed/en-old/bench-press.png, not marketing/screenshots/framed/en/bench-press.png. Run \`${INTRO_IMAGES_COMMAND}\`.`,
    ]);
  });
});

describe("the intro images", () => {
  const readFile = (file: string) => {
    const absolute = path.join(WORKSPACE_ROOT, file);

    return existsSync(absolute) ? readFileSync(absolute) : undefined;
  };

  it("are there for every App language, made from the marketing screenshots as they are", () => {
    expect(
      introImageProblems({
        appLanguages,
        lookup: introImages,
        manifest: manifest.images,
        readFile,
        scenes: INTRO_SCENES,
        screenshotFolders: Object.fromEntries(
          Object.entries(selection.languages).map(([language, { folder }]) => [
            language,
            folder,
          ])
        ),
      })
    ).toEqual([]);
  });

  it("add no more than about 5 MB to the app", () => {
    const total = manifest.images.reduce(
      (sum, { image }) => sum + (readFile(image)?.length ?? 0),
      0
    );

    expect(manifest.images).toHaveLength(
      appLanguages.length * INTRO_SCENES.length
    );
    expect(total).toBeLessThanOrEqual(MAX_TOTAL_BYTES);
  });

  it("are answered by Scene and App language", () => {
    for (const language of appLanguages) {
      for (const scene of INTRO_SCENES) {
        expect(introImage(scene, language)).toBe(introImages[language][scene]);
      }
    }
  });
});
