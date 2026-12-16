import { describe, expect, it } from "@jest/globals";

import {
  blankClipProblems,
  detailShare,
  MIN_DETAIL_SHARE,
} from "~/capture/driver/clip";
import type { ClipImage } from "~/capture/driver/clip";

/** A screen at the iPhone 18 Pro's 402 points, 3 pixels to a point. */
const WIDTH = 1206;
const HEIGHT = 600;

/** The clip's box on screen, in points. */
const CLIP = { bottom: 160, left: 8, right: 394, top: 40 };

const PATH = "/storage/v1/object/public/library/example/clip.mp4";

/** A screen of one colour, with `paint` drawing the pixels it answers for. */
const screen = (
  paint: (x: number, y: number) => readonly [number, number, number] | null
): ClipImage => {
  const pixels = new Uint8Array(WIDTH * HEIGHT * 4);

  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      const [red, green, blue] = paint(x, y) ?? [18, 18, 20];
      const at = (y * WIDTH + x) * 4;
      pixels.set([red, green, blue, 255], at);
    }
  }

  return { height: HEIGHT, pixels, width: WIDTH };
};

const insideClip = (x: number, y: number) =>
  x >= CLIP.left * 3 &&
  x < CLIP.right * 3 &&
  y >= CLIP.top * 3 &&
  y < CLIP.bottom * 3;

/** A grey figure on the clip's near-white backdrop, a fifth of its width. */
const clipWithFigure = screen((x, y) => {
  if (!insideClip(x, y)) {
    return null;
  }

  return x > 500 && x < 740 ? [128, 128, 132] : [236, 236, 234];
});

describe("a held clip on the screenshot", () => {
  it("passes a figure drawn over its backdrop", () => {
    expect(detailShare(clipWithFigure, CLIP)).toBeGreaterThan(MIN_DETAIL_SHARE);
    expect(blankClipProblems(clipWithFigure, CLIP, PATH)).toEqual([]);
  });

  it("fails a player showing one flat colour, light or dark, as missing media", () => {
    const white = screen((x, y) => (insideClip(x, y) ? [240, 240, 240] : null));
    const black = screen(() => [0, 0, 0]);

    for (const image of [white, black]) {
      expect(blankClipProblems(image, CLIP, PATH)).toEqual([
        {
          detail: "video-blank",
          message: `${PATH} shows a blank player`,
          reason: "missing-media",
        },
      ]);
    }
  });

  it("looks past the clip's rounded corners, where the screen shows through", () => {
    // Blank inside, but with the dark screen in a 20-pixel band at its edge.
    const cornered = screen((x, y) => {
      const edge =
        x < CLIP.left * 3 + 20 ||
        x >= CLIP.right * 3 - 20 ||
        y < CLIP.top * 3 + 20 ||
        y >= CLIP.bottom * 3 - 20;

      return insideClip(x, y) && !edge ? [240, 240, 240] : null;
    });

    expect(detailShare(cornered, CLIP)).toBe(0);
  });

  it("fails a clip with no area on the screenshot", () => {
    expect(
      blankClipProblems(
        clipWithFigure,
        { bottom: 400, left: 8, right: 394, top: 300 },
        PATH
      )
    ).toEqual([
      {
        detail: "video-no-area",
        message: `${PATH} has no area on the screenshot`,
        reason: "missing-media",
      },
    ]);
  });
});
