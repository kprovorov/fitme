import { crc32, deflateSync } from "node:zlib";

/** A PNG file's eight-byte signature. */
const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/** One PNG chunk: its length, type, data and the CRC of type and data. */
const chunk = (type: string, data: Buffer): Buffer => {
  const typed = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typed));

  return Buffer.concat([length, typed, crc]);
};

/** An RGB colour, each channel 0–255. */
export type Rgb = readonly [number, number, number];

/** A synthetic PNG painted pixel by pixel: `colorAt` answers each one. */
const paintedPng = (
  width: number,
  height: number,
  colorAt: (x: number, y: number) => Rgb
) => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  // Eight bits per channel, truecolour, default compression, filter and no
  // interlace.
  header.set([8, 2, 0, 0, 0], 8);

  // Each row starts with its filter type (0, none), then its pixels.
  const stride = 1 + width * 3;
  const pixels = Buffer.alloc(stride * height);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      pixels.set(colorAt(x, y), y * stride + 1 + x * 3);
    }
  }

  return Buffer.concat([
    SIGNATURE,
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};

/**
 * A synthetic PNG filled with one colour: the made-up media a Scene serves
 * instead of a real photo or Library thumbnail, so nothing private is needed
 * and every pixel is the same on every run.
 */
export const solidPng = (width: number, height: number, color: Rgb) =>
  paintedPng(width, height, () => color);

/** How many samples a side smooth each pixel of the avatar's edges. */
const SAMPLES = 4;

/**
 * Whether a point of the unit square is in the avatar's figure: a head over
 * shoulders that run off the bottom edge.
 */
const inFigure = (x: number, y: number) =>
  Math.hypot(x - 0.5, y - 0.4) <= 0.17 ||
  Math.hypot((x - 0.5) / 0.32, (y - 0.94) / 0.29) <= 1;

/**
 * A synthetic square Profile photo: a plain person's figure on a background,
 * nobody's face, which reads as an avatar where one flat colour would read as
 * a photo that never loaded.
 */
export const avatarPng = (size: number, figure: Rgb, background: Rgb) =>
  paintedPng(size, size, (x, y) => {
    let covered = 0;

    for (let sample = 0; sample < SAMPLES * SAMPLES; sample += 1) {
      const dx = ((sample % SAMPLES) + 0.5) / SAMPLES;
      const dy = (Math.floor(sample / SAMPLES) + 0.5) / SAMPLES;
      covered += Number(inFigure((x + dx) / size, (y + dy) / size));
    }

    const share = covered / (SAMPLES * SAMPLES);

    const mix = (from: number, to: number) =>
      Math.round(from + (to - from) * share);

    return [
      mix(background[0], figure[0]),
      mix(background[1], figure[1]),
      mix(background[2], figure[2]),
    ];
  });
