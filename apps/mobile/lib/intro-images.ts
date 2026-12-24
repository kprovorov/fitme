import type { AppLanguage } from "@fitme/core";

import type { IntroScene } from "~/assets/intro/images";
import { introImages } from "~/assets/intro/images";

export type { IntroScene } from "~/assets/intro/images";

/** The intro's Scenes, in the order it shows them. */
export const INTRO_SCENES = [
  "bench-press",
  "plan-detail",
  "arnold-plan-proposal",
] as const satisfies readonly IntroScene[];

/**
 * The intro's image of a Scene in an App language, as Metro's asset id: the
 * top of its Framed marketing screenshot, made by
 * `pnpm --filter @fitme/mobile intro-images` (`scripts/intro-images.mjs`).
 * The fade at its bottom is the screen's to draw.
 */
export const introImage = (scene: IntroScene, language: AppLanguage): number =>
  introImages[language][scene];
