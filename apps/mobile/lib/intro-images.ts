import type { AppLanguage } from "@fitme/core";
import { Image } from "expo-image";
import { Image as NativeImage } from "react-native";

import type { IntroScene } from "~/assets/intro/images";
import { INTRO_SCENES, introImages } from "~/assets/intro/images";

export { INTRO_SCENES, type IntroScene } from "~/assets/intro/images";

/**
 * The intro's image of a Scene in an App language, as Metro's asset id: the
 * top of its Framed marketing screenshot, made by
 * `pnpm --filter @fitme/mobile intro-images` (`scripts/intro-images.mjs`).
 * The fade at its bottom is the screen's to draw.
 */
export const introImage = (scene: IntroScene, language: AppLanguage): number =>
  introImages[language][scene];

/**
 * Decodes the intro's three images in an App language into memory ahead of
 * the intro (Welcome asks as it opens), so each screen shows its image as it
 * slides in rather than a moment after. Best effort: a failure only means
 * the image loads as it's shown.
 */
export const prefetchIntroImages = (language: AppLanguage) => {
  const uris = INTRO_SCENES.flatMap((scene) => {
    const uri = NativeImage.resolveAssetSource(
      introImage(scene, language)
    )?.uri;

    return uri ? [uri] : [];
  });

  Image.prefetch(uris, "memory").catch(() => undefined);
};
