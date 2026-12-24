import crypto from "node:crypto";

/** The command that makes the intro images again. */
export const INTRO_IMAGES_COMMAND = "pnpm --filter @fitme/mobile intro-images";

/** One image in `assets/intro/manifest.json`, paths from the workspace root. */
export interface IntroManifestEntry {
  appLanguage: string;
  image: string;
  scene: string;
  sha256: string;
  source: string;
  sourceSha256: string;
}

interface IntroImageCheck {
  /** Every App language, `@fitme/core`'s `appLanguages`. */
  appLanguages: readonly string[];
  /** The lookup's images, by App language and Scene (`assets/intro/images.ts`). */
  lookup: Readonly<
    Partial<Record<string, Readonly<Partial<Record<string, number>>>>>
  >;
  /** The script's manifest. */
  manifest: readonly IntroManifestEntry[];
  /** A file's bytes by its path from the workspace root, none when it's gone. */
  readFile: (workspacePath: string) => Uint8Array | undefined;
  /** The intro's Scenes. */
  scenes: readonly string[];
  /**
   * Each App language's folder of marketing screenshots, as
   * `marketing/screenshots/selection.json` names it.
   */
  screenshotFolders: Readonly<Partial<Record<string, string>>>;
}

const sha256 = (bytes: Uint8Array) =>
  crypto.createHash("sha256").update(bytes).digest("hex");

/** Where the script writes a Scene's image in an App language. */
export const introImagePath = (appLanguage: string, scene: string) =>
  `apps/mobile/assets/intro/${appLanguage}/${scene}.webp`;

const imageProblem = (
  entry: IntroManifestEntry,
  { readFile, screenshotFolders }: IntroImageCheck
): string | undefined => {
  const fix = `Run \`${INTRO_IMAGES_COMMAND}\`.`;
  const path = introImagePath(entry.appLanguage, entry.scene);
  const folder = screenshotFolders[entry.appLanguage];

  if (entry.image !== path) {
    return `${path}: the manifest names ${entry.image} instead. ${fix}`;
  }

  if (!folder) {
    return `${path}: marketing/screenshots/selection.json has no screenshots for the App language "${entry.appLanguage}". Add them, then run \`${INTRO_IMAGES_COMMAND}\`.`;
  }

  const screenshot = `marketing/screenshots/framed/${folder}/${entry.scene}.png`;

  if (entry.source !== screenshot) {
    return `${path}: it was made from ${entry.source}, not ${screenshot}. ${fix}`;
  }

  const image = readFile(entry.image);

  if (!image) {
    return `${entry.image}: the file is missing. ${fix}`;
  }

  if (sha256(image) !== entry.sha256) {
    return `${entry.image}: it isn't the image the script made. ${fix}`;
  }

  const source = readFile(entry.source);

  if (!source) {
    return `${entry.image}: its marketing screenshot ${entry.source} is gone. ${fix}`;
  }

  if (sha256(source) !== entry.sourceSha256) {
    return `${entry.image}: it was made from an older ${entry.source}. ${fix}`;
  }

  return undefined;
};

const missingImage = (
  appLanguage: string,
  scene: string,
  { screenshotFolders }: IntroImageCheck
) => {
  const missing = `${introImagePath(appLanguage, scene)}: the App language "${appLanguage}" has no ${scene} image.`;

  return screenshotFolders[appLanguage]
    ? `${missing} Run \`${INTRO_IMAGES_COMMAND}\`.`
    : `${missing} marketing/screenshots/selection.json has no screenshots for it: capture them, then run \`${INTRO_IMAGES_COMMAND}\`.`;
};

/**
 * What's wrong with the onboarding intro's images: one line per problem,
 * each naming the image and the command that fixes it, none when every App
 * language has every Scene's image, made from the marketing screenshot as it
 * is now.
 */
export const introImageProblems = (check: IntroImageCheck): string[] => {
  const { appLanguages, lookup, manifest, scenes } = check;
  const problems: string[] = [];

  for (const appLanguage of appLanguages) {
    for (const scene of scenes) {
      const entry = manifest.find(
        (candidate) =>
          candidate.appLanguage === appLanguage && candidate.scene === scene
      );

      const problem =
        entry && lookup[appLanguage]?.[scene] !== undefined
          ? imageProblem(entry, check)
          : missingImage(appLanguage, scene, check);

      if (problem) {
        problems.push(problem);
      }
    }
  }

  const languages = new Set(appLanguages);

  for (const entry of manifest) {
    if (!languages.has(entry.appLanguage)) {
      problems.push(
        `${entry.image}: "${entry.appLanguage}" isn't an App language. Run \`${INTRO_IMAGES_COMMAND}\`.`
      );
    }
  }

  return problems;
};
