/// <reference types="node" />

// Reads and writes the pixels of 8-bit, non-interlaced PNGs, with Node's own
// zlib only (the scripts' CI job runs with no install). Every image is read as
// RGBA, one byte a channel; anything this can't read exactly (16-bit, palette,
// interlaced, a tRNS chunk) is refused, never converted.
import { Buffer, constants as bufferConstants } from "node:buffer";
import zlib from "node:zlib";

/**
 * @typedef {{height: number, pixels: Uint8Array, width: number}} Rgba
 * @typedef {Rgba & {alpha: boolean}} DecodedPng
 */

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

// Colour type → channels per pixel, for the 8-bit types read here.
/** @type {Map<number, number>} */
const CHANNELS = new Map([
  // greyscale
  [0, 1],
  // RGB
  [2, 3],
  // greyscale + alpha
  [4, 2],
  // RGB + alpha
  [6, 4],
]);

const ALPHA_COLOR_TYPES = new Set([4, 6]);
const KNOWN_CRITICAL = new Set(["IHDR", "IDAT", "IEND", "PLTE"]);
const IHDR_LENGTH = 13;
const MAX_FILTER_TYPE = 4;
const OPAQUE = 255;

// Bytes per pixel of what encodePng writes: 8-bit RGBA.
const RGBA_BYTES = 4;
const CHUNK_OVERHEAD = 12;

export class PngError extends Error {
  /**
   * @param {string} message Why the bytes aren't a PNG this reads.
   * @param {ErrorOptions} [options] Error cause.
   */
  constructor(message, options) {
    super(message, options);
    this.name = "PngError";
  }
}

/**
 * @param {Buffer} bytes PNG file bytes.
 * @returns {{data: Buffer, type: string}[]} Its chunks, CRCs checked.
 */
const readChunks = (bytes) => {
  /** @type {{data: Buffer, type: string}[]} */
  const chunks = [];
  let offset = PNG_SIGNATURE.length;

  while (chunks.at(-1)?.type !== "IEND") {
    if (offset + CHUNK_OVERHEAD > bytes.length) {
      throw new PngError("it ends before its IEND chunk");
    }

    const end = offset + CHUNK_OVERHEAD + bytes.readUInt32BE(offset);

    if (end > bytes.length) {
      throw new PngError("it ends inside a chunk");
    }

    const body = bytes.subarray(offset + 4, end - 4);

    if (zlib.crc32(body) !== bytes.readUInt32BE(end - 4)) {
      throw new PngError("a chunk's CRC doesn't match");
    }

    chunks.push({
      data: body.subarray(4),
      type: body.subarray(0, 4).toString("latin1"),
    });
    offset = end;
  }

  if (offset !== bytes.length) {
    throw new PngError("it has data after its IEND chunk");
  }

  if (chunks.filter(({ type }) => type === "IHDR").length > 1) {
    throw new PngError("more than one IHDR chunk");
  }

  const imageData = chunks.flatMap(({ type }, i) =>
    type === "IDAT" ? [i] : []
  );

  if (imageData.some((index, i) => i > 0 && index !== imageData[i - 1] + 1)) {
    throw new PngError("its IDAT chunks aren't consecutive");
  }

  return chunks;
};

/**
 * @param {{data: Buffer, type: string}[]} chunks The PNG's chunks.
 * @returns {{channels: number, colorType: number, height: number, width: number}} Its header.
 */
const readHeader = (chunks) => {
  const [first] = chunks;

  if (first.type !== "IHDR" || first.data.length !== IHDR_LENGTH) {
    throw new PngError("it doesn't start with an IHDR chunk");
  }

  const { data } = first;
  const width = data.readUInt32BE(0);
  const height = data.readUInt32BE(4);

  const [bitDepth, colorType, compression, filter, interlace] =
    data.subarray(8);

  const channels = CHANNELS.get(colorType);

  if (width === 0 || height === 0 || compression !== 0 || filter !== 0) {
    throw new PngError("its IHDR chunk is invalid");
  }

  if (bitDepth !== 8 || channels === undefined || interlace !== 0) {
    throw new PngError(
      `it's ${bitDepth}-bit, colour type ${colorType}${interlace === 0 ? "" : ", interlaced"}; only 8-bit greyscale, RGB or RGBA without interlacing is read`
    );
  }

  const unknown = chunks.find(
    ({ type }) => /^[A-Z]/u.test(type) && !KNOWN_CRITICAL.has(type)
  );

  if (unknown) {
    throw new PngError(`an unknown critical chunk (${unknown.type})`);
  }

  if (chunks.some(({ type }) => type === "tRNS")) {
    throw new PngError(
      "it has a tRNS chunk; use an alpha channel for transparency"
    );
  }

  return { channels, colorType, height, width };
};

/**
 * @param {number} left Byte to the left.
 * @param {number} up Byte above.
 * @param {number} upLeft Byte above and to the left.
 * @returns {number} The Paeth predictor.
 */
const paeth = (left, up, upLeft) => {
  const estimate = left + up - upLeft;
  const toLeft = Math.abs(estimate - left);
  const toUp = Math.abs(estimate - up);
  const toUpLeft = Math.abs(estimate - upLeft);

  if (toLeft <= toUp && toLeft <= toUpLeft) {
    return left;
  }

  return toUp <= toUpLeft ? up : upLeft;
};

/**
 * What a filter type predicts a byte from its neighbours.
 * @param {number} filter Filter type, 0 to 4.
 * @param {{left: number, up: number, upLeft: number}} neighbours The bytes to the left, above, and above-left.
 * @returns {number} The predicted byte.
 */
const predict = (filter, { left, up, upLeft }) => {
  if (filter === 1) {
    return left;
  }

  if (filter === 2) {
    return up;
  }

  if (filter === 3) {
    return Math.floor((left + up) / 2);
  }

  return filter === 4 ? paeth(left, up, upLeft) : 0;
};

/**
 * Reverses one scanline's filter in place.
 * @param {{bpp: number, filter: number, line: Uint8Array, previous: Uint8Array}} row The scanline.
 */
const unfilter = ({ bpp, filter, line, previous }) => {
  for (let i = 0; i < line.length; i += 1) {
    // A Uint8Array stores the sum modulo 256, as the filters need.
    line[i] += predict(filter, {
      left: i >= bpp ? line[i - bpp] : 0,
      up: previous[i],
      upLeft: i >= bpp ? previous[i - bpp] : 0,
    });
  }
};

/**
 * The chunk types of a PNG, in order, CRCs checked: whether it carries
 * anything besides its image (text, a timestamp, an ICC profile).
 * @param {Buffer} bytes PNG file bytes.
 * @returns {string[]} Its chunk types.
 */
export const pngChunkTypes = (bytes) => {
  if (!bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    throw new PngError("no PNG signature");
  }

  return readChunks(bytes).map(({ type }) => type);
};

/**
 * Decodes a PNG to RGBA pixels, or throws a PngError saying why it can't.
 * @param {Buffer} bytes PNG file bytes.
 * @returns {DecodedPng} Its size, pixels and whether it has an alpha channel.
 */
export const decodePng = (bytes) => {
  if (!bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    throw new PngError("no PNG signature");
  }

  const chunks = readChunks(bytes);
  const { channels, colorType, height, width } = readHeader(chunks);
  const stride = width * channels;
  const expected = height * (stride + 1);

  const data = Buffer.concat(
    chunks.filter(({ type }) => type === "IDAT").map(({ data: d }) => d)
  );

  let raw;

  try {
    raw = zlib.inflateSync(data, {
      maxOutputLength: Math.min(expected + 1, bufferConstants.MAX_LENGTH),
    });
  } catch (error) {
    throw new PngError("its image data doesn't inflate", { cause: error });
  }

  if (raw.length !== expected) {
    throw new PngError(
      `its image data is ${raw.length < expected ? "short" : "too long"}`
    );
  }

  const pixels = new Uint8Array(width * height * 4);
  let previous = new Uint8Array(stride);

  for (let y = 0; y < height; y += 1) {
    const start = y * (stride + 1);
    const filter = raw[start];

    if (filter > MAX_FILTER_TYPE) {
      throw new PngError("a scanline has an unknown filter type");
    }

    const line = new Uint8Array(raw.subarray(start + 1, start + 1 + stride));
    unfilter({ bpp: channels, filter, line, previous });

    for (let x = 0; x < width; x += 1) {
      const from = x * channels;
      const to = (y * width + x) * 4;
      const grey = channels < 3;

      pixels[to] = line[from];
      pixels[to + 1] = grey ? line[from] : line[from + 1];
      pixels[to + 2] = grey ? line[from] : line[from + 2];
      pixels[to + 3] =
        channels === 2 || channels === 4 ? line[from + channels - 1] : OPAQUE;
    }

    previous = line;
  }

  return { alpha: ALPHA_COLOR_TYPES.has(colorType), height, pixels, width };
};

/**
 * @param {string} type Chunk type.
 * @param {Buffer} data Chunk data.
 * @returns {Buffer} The chunk with its length and CRC.
 */
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const length = Buffer.alloc(4);
  const crc = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  crc.writeUInt32BE(zlib.crc32(body));

  return Buffer.concat([length, body, crc]);
};

/**
 * Filters one scanline, picking the filter type whose bytes add up smallest
 * (as signed values), which is libpng's heuristic.
 * @param {Uint8Array} line The scanline.
 * @param {Uint8Array} previous The scanline above it.
 * @returns {Uint8Array} The filter type byte, then the filtered bytes.
 */
const filterLine = (line, previous) => {
  let best = new Uint8Array(0);
  let bestScore = Number.POSITIVE_INFINITY;

  for (let filter = 0; filter <= MAX_FILTER_TYPE; filter += 1) {
    const out = new Uint8Array(line.length + 1);
    let score = 0;
    out[0] = filter;

    for (let i = 0; i < line.length; i += 1) {
      // A Uint8Array stores the difference modulo 256, as the filters need.
      out[i + 1] =
        line[i] -
        predict(filter, {
          left: i >= RGBA_BYTES ? line[i - RGBA_BYTES] : 0,
          up: previous[i],
          upLeft: i >= RGBA_BYTES ? previous[i - RGBA_BYTES] : 0,
        });
      score += out[i + 1] < 128 ? out[i + 1] : 256 - out[i + 1];
    }

    if (score < bestScore) {
      best = out;
      bestScore = score;
    }
  }

  return best;
};

/**
 * Encodes RGBA pixels as an 8-bit RGBA PNG. The same pixels and level always
 * give the same bytes with the same zlib.
 * @param {Rgba} image The pixels.
 * @param {{level?: number}} [options] zlib level, 9 by default.
 * @returns {Buffer} The PNG file bytes.
 */
export const encodePng = ({ height, pixels, width }, options = {}) => {
  const stride = width * RGBA_BYTES;
  /** @type {Uint8Array[]} */
  const lines = [];
  let previous = new Uint8Array(stride);

  for (let y = 0; y < height; y += 1) {
    const line = pixels.subarray(y * stride, (y + 1) * stride);
    lines.push(filterLine(line, previous));
    previous = line;
  }

  const header = Buffer.alloc(IHDR_LENGTH);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  // 8-bit RGBA, deflate, adaptive filtering, no interlacing.
  header.set([8, 6, 0, 0, 0], 8);

  return Buffer.concat([
    PNG_SIGNATURE,
    chunk("IHDR", header),
    chunk(
      "IDAT",
      zlib.deflateSync(Buffer.concat(lines), { level: options.level ?? 9 })
    ),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};
