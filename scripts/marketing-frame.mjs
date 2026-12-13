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
 * Whether a framed pixel is the frame's own: no screen, island or reflection.
 * @param {Frame} layers The frame.
 * @param {number} at Framed byte index.
 * @returns {boolean} Whether it shows the frame untouched.
 */
const isFrame = ({ mask, overlay }, at) =>
  mask[at] === 0 && overlay[at + 3] === 0;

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

  for (let y = 0; y < FRAMED_HEIGHT; y += 1) {
    const row = [];

    for (let x = 0; x < FRAMED_WIDTH; x += 1) {
      const at = (y * FRAMED_WIDTH + x) * 4;

      if (isScreen(layers, at)) {
        const from = framed ? at : barePixelAt(x, y) * 4;
        row.push(...image.pixels.subarray(from, from + 4));
      }
    }

    hash.update(Uint8Array.from(row));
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
        }
      }

      if (matches) {
        return [dx, dy];
      }
    }
  }

  return null;
};

/**
 * @param {{count: number, first: [number, number] | null}} mismatch Pixels that differ.
 * @returns {string} How many, and where the first one is.
 */
const describe = ({ count, first }) =>
  `${count} pixel${count === 1 ? "" : "s"}, first at (${first?.join(", ")})`;

/**
 * Checks a Framed screenshot against its Bare screenshot: the screen shows the
 * Bare screenshot's pixels where nothing is drawn over them, and everywhere
 * else off the screen it's the frame, bezel and transparent exterior exactly.
 * The anti-aliased rounded corners and the island's edge aren't compared.
 * @param {{bare: Rgba, framed: Rgba}} pair Both decoded, at their right sizes.
 * @returns {string[]} What's wrong, if anything.
 */
export const comparePair = ({ bare, framed }) => {
  const layers = loadFrame();

  const screen = {
    count: 0,
    first: /** @type {[number, number] | null} */ (null),
  };

  const bezel = {
    count: 0,
    first: /** @type {[number, number] | null} */ (null),
  };

  const exterior = {
    count: 0,
    first: /** @type {[number, number] | null} */ (null),
  };

  for (let y = 0; y < FRAMED_HEIGHT; y += 1) {
    for (let x = 0; x < FRAMED_WIDTH; x += 1) {
      const at = (y * FRAMED_WIDTH + x) * 4;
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
      } else if (
        isFrame(layers, at) &&
        !samePixel(framed.pixels, at, layers.base, at)
      ) {
        mismatch = layers.base[at + 3] === 0 ? exterior : bezel;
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
        ? `its screen doesn't show the Bare screenshot: ${describe(screen)} of the screen differ`
        : `its screen is shifted by (${offset.join(", ")}) px from where the frame puts it`
    );
  }

  if (bezel.count > 0) {
    problems.push(
      `its frame and bezel aren't the device frame's: ${describe(bezel)} differ`
    );
  }

  if (exterior.count > 0) {
    problems.push(`its exterior isn't transparent: ${describe(exterior)}`);
  }

  return problems;
};
