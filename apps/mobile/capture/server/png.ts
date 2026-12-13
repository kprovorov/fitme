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

/**
 * A synthetic PNG filled with one colour: the made-up media a Scene serves
 * instead of a real photo or Library thumbnail, so nothing private is needed
 * and every pixel is the same on every run.
 */
export const solidPng = (width: number, height: number, [r, g, b]: Rgb) => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  // Eight bits per channel, truecolour, default compression, filter and no
  // interlace.
  header.set([8, 2, 0, 0, 0], 8);

  // Each row starts with its filter type (0, none), then its pixels.
  const row = Buffer.alloc(1 + width * 3);

  for (let x = 0; x < width; x += 1) {
    row.set([r, g, b], 1 + x * 3);
  }

  const pixels = Buffer.concat(Array.from({ length: height }, () => row));

  return Buffer.concat([
    SIGNATURE,
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};
