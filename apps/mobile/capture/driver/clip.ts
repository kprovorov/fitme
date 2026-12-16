/**
 * Whether a held clip shows a picture on the screenshot: a blank player (the
 * near-white box a clip loads into, a black layer, the placeholder's flat
 * tile) is one colour from edge to edge, while every Library clip draws its
 * figure over its backdrop. The app's `held` report says the frame was
 * drawn; this checks it is on the screenshot.
 */
import type { AttemptProblem } from "./reasons";
import type { Bounds } from "./screen";
import { SCREEN } from "./screen";

/** A decoded RGBA screenshot (`scripts/png-pixels.mjs`' `decodePng`). */
export interface ClipImage {
  readonly height: number;
  readonly pixels: Uint8Array;
  readonly width: number;
}

/**
 * How far in from the clip's bounds to look, in pixels: past its rounded
 * corners, which show the screen behind them.
 */
const INSET_PX = 24;

/** How far a pixel's luma must be from the clip's commonest to count. */
const LUMA_DISTANCE = 24;

/**
 * The share of the clip's pixels that must stand out from its commonest
 * colour: a figure covers several times this, a blank player none.
 */
export const MIN_DETAIL_SHARE = 0.02;

const lumaAt = (pixels: Uint8Array, offset: number) =>
  0.2126 * (pixels[offset] ?? 0) +
  0.7152 * (pixels[offset + 1] ?? 0) +
  0.0722 * (pixels[offset + 2] ?? 0);

/** The share of the region's pixels standing out from its commonest luma. */
export const detailShare = (
  image: ClipImage,
  bounds: Bounds
): number | null => {
  const scale = image.width / SCREEN.width;

  const inset = (points: number, by: number) => Math.round(points * scale) + by;

  const left = Math.max(0, inset(bounds.left, INSET_PX));
  const right = Math.min(image.width, inset(bounds.right, -INSET_PX));
  const top = Math.max(0, inset(bounds.top, INSET_PX));
  const bottom = Math.min(image.height, inset(bounds.bottom, -INSET_PX));

  if (
    right <= left ||
    bottom <= top ||
    image.pixels.length < image.width * image.height * 4
  ) {
    return null;
  }

  const lumas = new Uint8Array((right - left) * (bottom - top));
  const histogram = new Uint32Array(256);
  let at = 0;

  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const luma = Math.round(lumaAt(image.pixels, (y * image.width + x) * 4));
      lumas[at] = luma;
      histogram[luma] = (histogram[luma] ?? 0) + 1;
      at += 1;
    }
  }

  let commonest = 0;

  for (let luma = 1; luma < histogram.length; luma += 1) {
    if ((histogram[luma] ?? 0) > (histogram[commonest] ?? 0)) {
      commonest = luma;
    }
  }

  let standing = 0;

  for (const luma of lumas) {
    if (Math.abs(luma - commonest) > LUMA_DISTANCE) {
      standing += 1;
    }
  }

  return standing / lumas.length;
};

/** The clip on the screenshot: a picture, not one flat colour. */
export const blankClipProblems = (
  image: ClipImage,
  bounds: Bounds,
  path: string
): AttemptProblem[] => {
  const share = detailShare(image, bounds);

  if (share === null) {
    return [
      {
        detail: "video-no-area",
        message: `${path} has no area on the screenshot`,
        reason: "missing-media",
      },
    ];
  }

  return share >= MIN_DETAIL_SHARE
    ? []
    : [
        {
          detail: "video-blank",
          message: `${path} shows a blank player`,
          reason: "missing-media",
        },
      ];
};
