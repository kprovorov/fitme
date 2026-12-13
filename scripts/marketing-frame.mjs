/// <reference types="node" />

// The illustrated device frame around a marketing screenshot: builds a Framed
// screenshot from a Bare one, and checks a Framed screenshot against its Bare
// one. The frame is three layers drawn by marketing/screenshots/frame.py and
// committed in marketing/screenshots/frame/; they're blended as PIL's paste
// with a mask blends, so a Framed screenshot is the one frame.py drew. Nothing
// is ever resized.
import crypto from "node:crypto";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

import { decodePng } from "./png-pixels.mjs";

/**
 * @typedef {import("./png-pixels.mjs").Rgba} Rgba
 * @typedef {{base: Uint8Array, mask: Uint8Array, overlay: Uint8Array}} Frame
 */

// A Bare screenshot: the iPhone 18 Pro's native portrait capture.
export const BARE_WIDTH = 1206;
export const BARE_HEIGHT = 2622;

// A Framed screenshot, with the screen's top-left corner at SCREEN_OFFSET.
export const FRAMED_WIDTH = 1332;
export const FRAMED_HEIGHT = 2748;
const SCREEN_OFFSET = 63;

const FRAME_DIR = new URL("../marketing/screenshots/frame/", import.meta.url);
const OPAQUE = 255;

// How far a misaligned screen is searched for, in pixels each way.
const MAX_OFFSET = 4;

// Every this many screen pixels is compared when searching for an offset.
const OFFSET_SAMPLE_STEP = 97;

/** @type {Frame | undefined} */
let frame;

/**
 * @param {string} name Layer file.
 * @returns {Uint8Array} Its RGBA pixels.
 */
const readLayer = (name) => {
  const file = fileURLToPath(new URL(name, FRAME_DIR));
  const layer = decodePng(fs.readFileSync(file));

  if (layer.width !== FRAMED_WIDTH || layer.height !== FRAMED_HEIGHT) {
    throw new Error(
      `${file}: ${layer.width}×${layer.height}, needs ${FRAMED_WIDTH}×${FRAMED_HEIGHT}`
    );
  }

  return layer.pixels;
};

/** @returns {Frame} The frame's layers, read once. */
const loadFrame = () => {
  frame ??= {
    base: readLayer("base.png"),
    mask: readLayer("screen-mask.png"),
    overlay: readLayer("overlay.png"),
  };

  return frame;
};

/**
 * PIL's paste through a mask, for one byte: (to × (255 − amount) + from ×
 * amount) / 255, rounded as PIL rounds it.
 * @param {number} to The byte underneath.
 * @param {number} from The byte pasted.
 * @param {number} amount The mask, 0 to 255.
 * @returns {number} The blended byte.
 */
const blend = (to, from, amount) => {
  const sum = to * (OPAQUE - amount) + from * amount + 128;

  return Math.floor((Math.floor(sum / 256) + sum) / 256);
};

/**
 * @param {number} x Framed x.
 * @param {number} y Framed y.
 * @returns {number} The Bare screenshot's pixel index there, or -1 off screen.
 */
const barePixelAt = (x, y) => {
  const bx = x - SCREEN_OFFSET;
  const by = y - SCREEN_OFFSET;

  return bx < 0 || by < 0 || bx >= BARE_WIDTH || by >= BARE_HEIGHT
    ? -1
    : by * BARE_WIDTH + bx;
};

/**
 * Builds a Framed screenshot: the frame's base, the Bare screenshot through
 * the screen mask, then the island and the glass reflection over it.
 * @param {Rgba} bare A 1206×2622 Bare screenshot.
 * @returns {Rgba} The 1332×2748 Framed screenshot.
 */
export const frameScreenshot = (bare) => {
  const { base, mask, overlay } = loadFrame();
  const pixels = new Uint8Array(base);

  for (let y = 0; y < FRAMED_HEIGHT; y += 1) {
    for (let x = 0; x < FRAMED_WIDTH; x += 1) {
      const at = (y * FRAMED_WIDTH + x) * 4;
      const amount = mask[at];
      const source = barePixelAt(x, y);

      for (let channel = 0; channel < 4; channel += 1) {
        const screen = source === -1 ? 0 : bare.pixels[source * 4 + channel];

        if (amount > 0) {
          pixels[at + channel] = blend(pixels[at + channel], screen, amount);
        }

        if (overlay[at + 3] > 0) {
          pixels[at + channel] = blend(
            pixels[at + channel],
            channel === 3 ? OPAQUE : overlay[at + channel],
            overlay[at + 3]
          );
        }
      }
    }
  }

  return { height: FRAMED_HEIGHT, pixels, width: FRAMED_WIDTH };
};

/**
 * Whether a framed pixel is the Bare screenshot's own: fully on the screen,
 * clear of its rounded corners and the island.
 * @param {Frame} layers The frame.
 * @param {number} at Framed byte index.
 * @returns {boolean} Whether it shows the screen untouched.
 */
const isScreen = ({ mask, overlay }, at) =>
  mask[at] === OPAQUE && overlay[at + 3] === 0;

/**
 * What a framed pixel the screen doesn't reach shows, whatever the Bare
 * screenshot is: the frame's base with the reflection over it, or the island's
 * opaque middle. Null where the screen shows through, wholly or blended.
 * @param {Frame} layers The frame.
 * @param {number} at Framed byte index.
 * @returns {number[] | null} Its RGBA, or null.
 */
const framePixel = ({ base, mask, overlay }, at) => {
  const amount = overlay[at + 3];

  if (mask[at] === 0) {
    return [0, 1, 2, 3].map((channel) =>
      amount === 0
        ? base[at + channel]
        : blend(
            base[at + channel],
            channel === 3 ? OPAQUE : overlay[at + channel],
            amount
          )
    );
  }

  return amount === OPAQUE
    ? [overlay[at], overlay[at + 1], overlay[at + 2], OPAQUE]
    : null;
};

/**
 * @param {Uint8Array} a Pixels.
 * @param {number} i Byte index in a.
 * @param {Uint8Array} b Pixels.
 * @param {number} j Byte index in b.
 * @returns {boolean} Whether the two pixels are the same RGBA.
 */
const samePixel = (a, i, b, j) =>
  a[i] === b[j] &&
  a[i + 1] === b[j + 1] &&
  a[i + 2] === b[j + 2] &&
  a[i + 3] === b[j + 3];

/**
 * A hash of the screen pixels a Framed screenshot shows untouched, read from
 * a Bare screenshot or a Framed one, so a Framed screenshot built from another
 * pair's Bare screenshot can be named.
 * @param {Rgba} image A Bare or Framed screenshot.
 * @returns {string} sha256 of those pixels.
 */
export const screenHash = (image) => {
  const layers = loadFrame();
  const framed = image.width === FRAMED_WIDTH;
  const hash = crypto.createHash("sha256");
  const { pixels } = image;
  // One row's screen pixels, filled in place rather than grown pixel by
  // pixel: the same bytes go into the hash either way.
  const row = new Uint8Array(FRAMED_WIDTH * 4);

  for (let y = 0; y < FRAMED_HEIGHT; y += 1) {
    let length = 0;

    for (let x = 0; x < FRAMED_WIDTH; x += 1) {
      const at = (y * FRAMED_WIDTH + x) * 4;

      if (isScreen(layers, at)) {
        const from = framed ? at : barePixelAt(x, y) * 4;
        row[length] = pixels[from];
        row[length + 1] = pixels[from + 1];
        row[length + 2] = pixels[from + 2];
        row[length + 3] = pixels[from + 3];
        length += 4;
      }
    }

    hash.update(row.subarray(0, length));
  }

  return hash.digest("hex");
};

/**
 * The offset (dx, dy) at which the Bare screenshot matches every sampled
 * screen pixel of the Framed one, when the screen sits shifted.
 * @param {{bare: Rgba, framed: Rgba, layers: Frame}} images The pair.
 * @returns {[number, number] | null} The offset, or null.
 */
const findOffset = ({ bare, framed, layers }) => {
  for (let dy = -MAX_OFFSET; dy <= MAX_OFFSET; dy += 1) {
    for (let dx = -MAX_OFFSET; dx <= MAX_OFFSET; dx += 1) {
      if (dx === 0 && dy === 0) {
        continue;
      }

      let matches = true;
      let compared = 0;

      for (
        let i = 0;
        matches && i < FRAMED_WIDTH * FRAMED_HEIGHT;
        i += OFFSET_SAMPLE_STEP
      ) {
        const x = i % FRAMED_WIDTH;
        const y = Math.floor(i / FRAMED_WIDTH);
        const source = barePixelAt(x - dx, y - dy);

        // Compared only where both places show the screen untouched: the
        // shifted screen's corners and island edge are blended.
        if (
          source !== -1 &&
          isScreen(layers, i * 4) &&
          isScreen(layers, ((y - dy) * FRAMED_WIDTH + x - dx) * 4)
        ) {
          matches = samePixel(framed.pixels, i * 4, bare.pixels, source * 4);
          compared += 1;
        }
      }

      if (matches && compared > 0) {
        return [dx, dy];
      }
    }
  }

  return null;
};

/**
 * @typedef {{count: number, first: [number, number] | null}} Mismatch
 */

/** @returns {Mismatch} No pixels yet. */
const noMismatch = () => ({ count: 0, first: null });

/**
 * @param {Mismatch} mismatch Pixels that differ.
 * @returns {string} How many, and where the first one is.
 */
const describeMismatch = ({ count, first }) =>
  `${count} pixel${count === 1 ? "" : "s"}, first at (${first?.join(", ")})`;

/**
 * Checks a Framed screenshot against its Bare screenshot: the screen shows the
 * Bare screenshot's pixels where nothing is drawn over them, the island and
 * everything off the screen are the frame's exactly (its band, bezel, buttons
 * and reflection), and the exterior is transparent. The anti-aliased rounded
 * corners and the island's edge, where the two blend, aren't compared.
 * @param {{bare: Rgba, framed: Rgba}} pair Both decoded, at their right sizes.
 * @returns {string[]} What's wrong, if anything.
 */
export const comparePair = ({ bare, framed }) => {
  const layers = loadFrame();

  const screen = noMismatch();
  const frameParts = noMismatch();
  const exterior = noMismatch();

  for (let y = 0; y < FRAMED_HEIGHT; y += 1) {
    for (let x = 0; x < FRAMED_WIDTH; x += 1) {
      const at = (y * FRAMED_WIDTH + x) * 4;
      const expected = framePixel(layers, at);
      let mismatch = null;

      if (isScreen(layers, at)) {
        mismatch = samePixel(
          framed.pixels,
          at,
          bare.pixels,
          barePixelAt(x, y) * 4
        )
          ? null
          : screen;
      } else if (expected?.[3] === 0) {
        // Transparent is transparent, whatever colour an optimiser left.
        mismatch = framed.pixels[at + 3] === 0 ? null : exterior;
      } else if (
        expected !== null &&
        !expected.every(
          (value, channel) => framed.pixels[at + channel] === value
        )
      ) {
        mismatch = frameParts;
      }

      if (mismatch !== null) {
        mismatch.count += 1;
        mismatch.first ??=
          mismatch === screen ? [x - SCREEN_OFFSET, y - SCREEN_OFFSET] : [x, y];
      }
    }
  }

  /** @type {string[]} */
  const problems = [];

  if (screen.count > 0) {
    const offset = findOffset({ bare, framed, layers });

    problems.push(
      offset === null
        ? `its screen doesn't show the Bare screenshot: ${describeMismatch(screen)} of the screen differ`
        : `its screen is shifted by (${offset.join(", ")}) px from where the frame puts it`
    );
  }

  if (frameParts.count > 0) {
    problems.push(
      `its band, bezel, island or reflection isn't the device frame's: ${describeMismatch(frameParts)} differ`
    );
  }

  if (exterior.count > 0) {
    problems.push(
      `its exterior isn't transparent: ${describeMismatch(exterior)}`
    );
  }

  return problems;
};

/**
 * @param {import("./png-pixels.mjs").DecodedPng} image The decoded PNG.
 * @param {{height: number, what: string, width: number}} needed Its size.
 * @returns {string | null} What's wrong with its size.
 */
export const sizeProblem = (image, { height, what, width }) => {
  if (image.width === width && image.height === height) {
    return null;
  }

  const actual = `${image.width}×${image.height}`;

  return image.width === height && image.height === width
    ? `landscape (${actual}); a ${what} is portrait ${width}×${height}`
    : `${actual}; a ${what} is exactly ${width}×${height}, never resized`;
};

/**
 * A Bare screenshot is the simulator's capture as it is: 1206×2622 portrait,
 * fully opaque.
 * @param {import("./png-pixels.mjs").DecodedPng} image The decoded PNG.
 * @returns {string[]} What's wrong with it.
 */
export const bareProblems = (image) => {
  const size = sizeProblem(image, {
    height: BARE_HEIGHT,
    what: "Bare screenshot",
    width: BARE_WIDTH,
  });

  if (size !== null) {
    return [size];
  }

  let transparent = 0;
  let first = -1;

  for (let i = 3; i < image.pixels.length; i += 4) {
    if (image.pixels[i] !== OPAQUE) {
      transparent += 1;
      first = first === -1 ? (i - 3) / 4 : first;
    }
  }

  return transparent === 0
    ? []
    : [
        `${transparent} transparent pixel${transparent === 1 ? "" : "s"}, first at (${first % image.width}, ${Math.floor(first / image.width)}); a Bare screenshot is fully opaque`,
      ];
};
