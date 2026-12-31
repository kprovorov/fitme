/// <reference types="node" />
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

import { decodePng, encodePng } from "./png-pixels.mjs";

// The frame and check commands, run as a capture run would run them, against
// synthetic screenshots in temporary directories: no simulator, no committed
// capture.

const SCRIPT = fileURLToPath(
  new URL("marketing-screenshots.mjs", import.meta.url)
);

const BARE = [1206, 2622];
const FRAMED = [1332, 2748];
const OFFSET = 63;

// Two Scenes in two App languages: four pairs.
const FILTERS = ["--scenes", "library,plan-detail", "--languages", "en,uk"];

const PAIRS = [
  ["en-US", "plan-detail"],
  ["en-US", "library"],
  ["uk-UA", "plan-detail"],
  ["uk-UA", "library"],
];

/** @type {string[]} */
const tempDirs = [];

after(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { force: true, recursive: true });
  }
});

const tempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "marketing-frame-"));
  tempDirs.push(dir);

  return dir;
};

/**
 * @param {string} folder Source folder.
 * @param {string} scene Scene id.
 */
const barePath = (folder, scene) =>
  `marketing/screenshots/iphone/${folder}/${scene}.png`;

/**
 * @param {string} folder Source folder.
 * @param {string} scene Scene id.
 */
const framedPath = (folder, scene) =>
  `marketing/screenshots/framed/${folder}/${scene}.png`;

/**
 * A screen whose every pixel depends on where it is and on the seed, so a
 * shifted screen or another pair's screen never matches by accident.
 * @param {number} seed Which screen.
 * @param {[number, number]} [size] Width and height.
 */
const pattern = (seed, [width, height] = [BARE[0], BARE[1]]) => {
  const pixels = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      pixels[at] = x % 256;
      pixels[at + 1] = y % 256;
      pixels[at + 2] = (x * 7 + y * 13 + seed * 31) % 256;
      pixels[at + 3] = 255;
    }
  }

  return { height, pixels, width };
};

/**
 * The Dynamic Island the simulator draws into some Bare screenshots, always in
 * the same place (iPhone 18 Pro, iOS 27.2): 284×110 px from (461, 42). For
 * each of its rows, how far its edge sits in from that box on either side,
 * measured on the committed captures. Its corners are a little squarer than a
 * plain rounded rectangle's.
 */
const SIMULATOR_ISLAND = {
  insets: [
    52, 46, 41, 38, 34, 32, 30, 28, 26, 24, 22, 21, 20, 19, 17, 16, 15, 14, 14,
    13, 12, 11, 10, 10, 9, 8, 8, 7, 7, 6, 5, 5, 5, 4, 4, 3, 3, 3, 2, 2, 2, 1, 1,
    1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1,
    1, 2, 2, 2, 3, 3, 3, 4, 4, 5, 5, 6, 6, 6, 7, 8, 8, 9, 10, 10, 11, 12, 13,
    14, 14, 15, 16, 17, 19, 20, 21, 23, 24, 26, 28, 30, 32, 34, 38, 41, 46, 52,
  ],
  width: 284,
  x: 461,
  y: 42,
};

/**
 * A plain screen in the app's background, as a capture has it, with or without
 * the simulator's island.
 * @param {{island: boolean}} options Whether the simulator drew its island.
 */
const plainScreen = ({ island }) => {
  const [width, height] = BARE;
  const pixels = new Uint8Array(width * height * 4);

  for (let at = 0; at < pixels.length; at += 4) {
    pixels.set([20, 20, 20, 255], at);
  }

  if (island) {
    for (const [row, inset] of SIMULATOR_ISLAND.insets.entries()) {
      const from = (SIMULATOR_ISLAND.y + row) * width + SIMULATOR_ISLAND.x;

      for (let x = inset; x < SIMULATOR_ISLAND.width - inset; x += 1) {
        pixels.set([0, 0, 0, 255], (from + x) * 4);
      }
    }
  }

  return { height, pixels, width };
};

/**
 * @param {string} root Fake checkout.
 * @param {string} file Repo-relative path.
 * @param {Uint8Array | string} bytes Contents.
 */
const write = (root, file, bytes) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), bytes);
};

/**
 * @param {string} root Fake checkout.
 * @param {string} file Repo-relative path.
 */
const read = (root, file) => decodePng(fs.readFileSync(path.join(root, file)));

/**
 * @param {string} root Fake checkout.
 * @param {string} file Repo-relative path.
 * @param {(pixels: Uint8Array, width: number) => void} change Edits the decoded pixels.
 */
const edit = (root, file, change) => {
  const image = read(root, file);
  change(image.pixels, image.width);
  write(root, file, encodePng(image, { level: 1 }));
};

/**
 * An RGB PNG with no alpha channel, which encodePng never writes.
 * @param {{height: number, pixels: Uint8Array, width: number}} image RGBA pixels.
 */
const encodeRgb = ({ height, pixels, width }) => {
  const rows = Buffer.alloc(height * (width * 3 + 1));

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const from = (y * width + x) * 4;
      rows.set(
        pixels.subarray(from, from + 3),
        y * (width * 3 + 1) + 1 + x * 3
      );
    }
  }

  /** @param {string} type Chunk type. @param {Buffer} data Chunk data. */
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const sizes = Buffer.alloc(8);
    sizes.writeUInt32BE(data.length, 0);
    sizes.writeUInt32BE(zlib.crc32(body), 4);

    return Buffer.concat([sizes.subarray(0, 4), body, sizes.subarray(4)]);
  };

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(rows, { level: 1 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};

/**
 * @param {Uint8Array} pixels RGBA pixels.
 * @param {number} width Their width.
 * @param {number} x Column.
 * @param {number} y Row.
 */
const pixelAt = (pixels, width, x, y) => [
  ...pixels.subarray((y * width + x) * 4, (y * width + x) * 4 + 4),
];

/**
 * Runs the public command from a scratch directory with an empty environment
 * but PATH.
 * @param {string[]} args Command arguments.
 */
const run = (args) =>
  spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: tempDir(),
    encoding: "utf-8",
    env: { PATH: process.env.PATH ?? "" },
  });

/**
 * @param {string} root Fake checkout.
 * @param {string[]} [filters] Selection.
 */
const check = (root, filters = FILTERS) => {
  const result = run(["check", ...filters, "--root", root]);

  return { ...result, json: JSON.parse(result.stdout) };
};

/**
 * @param {any} json The command's JSON.
 * @param {string} folder Source folder.
 * @param {string} scene Scene id.
 */
const captureOf = (json, folder, scene) =>
  json.captures.find(
    (/** @type {any} */ capture) =>
      capture.folder === folder && capture.scene === scene
  );

/**
 * @param {string} root Fake checkout.
 * @returns {string[]} Every file under it, repo-relative and sorted.
 */
const filesUnder = (root) =>
  fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(root, path.join(entry.parentPath, entry.name))
    )
    .toSorted();

/** A fake checkout holding the four pairs' Bare screenshots, framed once. */
let framedRoot = "";

/** What `frame` answered for framedRoot. */
let framing = /** @type {ReturnType<typeof run>} */ ({});

/** A copy of the framed fake checkout, for a test to break. */
const framedCopy = () => {
  const root = tempDir();
  fs.cpSync(framedRoot, root, { recursive: true });

  return root;
};

before(() => {
  framedRoot = tempDir();

  for (const [index, [folder, scene]] of PAIRS.entries()) {
    write(
      framedRoot,
      barePath(folder, scene),
      encodePng(pattern(index), { level: 1 })
    );
  }

  framing = run(["frame", ...FILTERS, "--root", framedRoot]);
});

void describe("frame", () => {
  void test("frames each Bare screenshot, its screen untouched, the exterior transparent", () => {
    assert.equal(framing.status, 0, framing.stderr);
    assert.equal(framing.stderr, "");

    assert.deepEqual(
      filesUnder(framedRoot),
      PAIRS.flatMap(([folder, scene]) => [
        framedPath(folder, scene),
        barePath(folder, scene),
      ]).toSorted()
    );

    const json = JSON.parse(framing.stdout);
    assert.equal(json.ok, true);
    assert.deepEqual(json.problems, []);

    for (const [index, [folder, scene]] of PAIRS.entries()) {
      const capture = captureOf(json, folder, scene);
      const bare = pattern(index);
      const framed = read(framedRoot, framedPath(folder, scene));
      const bytes = fs.readFileSync(path.join(framedRoot, capture.framed.path));

      assert.equal(capture.ok, true);
      assert.equal(
        capture.framed.sha256,
        crypto.createHash("sha256").update(bytes).digest("hex")
      );
      assert.deepEqual([framed.width, framed.height], FRAMED);
      assert.equal(framed.alpha, true);

      // The exterior, past the rounded body, is transparent.
      assert.equal(pixelAt(framed.pixels, FRAMED[0], 0, 0)[3], 0);
      assert.equal(pixelAt(framed.pixels, FRAMED[0], 1331, 2747)[3], 0);
      // The bezel is the frame's black glass.
      assert.deepEqual(
        pixelAt(framed.pixels, FRAMED[0], OFFSET - 15, 1300),
        [6, 6, 8, 255]
      );
      // The island is drawn over the screen.
      assert.deepEqual(
        pixelAt(framed.pixels, FRAMED[0], 666, OFFSET + 80),
        [0, 0, 0, 255]
      );

      // The screen is the Bare screenshot, pixel for pixel, at its offset.
      for (const [x, y] of [
        [603, 1311],
        [200, 400],
        [1000, 2400],
        [10, 1311],
        [1195, 300],
      ]) {
        assert.deepEqual(
          pixelAt(framed.pixels, FRAMED[0], x + OFFSET, y + OFFSET),
          pixelAt(bare.pixels, BARE[0], x, y),
          `(${x}, ${y})`
        );
      }
    }
  });

  void test("frames pixel for pixel as Pillow blends the frame's layers", () => {
    // pattern(0) through the committed layers, pasted by Pillow 11.3 as
    // frame.py's docstring says, so a change to the layers or the blending
    // shows.
    const framed = read(framedRoot, framedPath(PAIRS[0][0], PAIRS[0][1]));

    assert.equal(
      crypto.createHash("sha256").update(framed.pixels).digest("hex"),
      "71e9c995603ca8ef8b91a5d5a15a0e6970fda853061689796227ba24fafb0847"
    );
  });

  void test("the frame's island hides the simulator's, whether or not a capture has it", () => {
    const root = tempDir();
    const withIsland = framedPath("en-US", "library");
    const without = framedPath("uk-UA", "library");

    write(
      root,
      barePath("en-US", "library"),
      encodePng(plainScreen({ island: true }), { level: 1 })
    );
    write(
      root,
      barePath("uk-UA", "library"),
      encodePng(plainScreen({ island: false }), { level: 1 })
    );

    const result = run([
      "frame",
      "--scenes",
      "library",
      "--languages",
      "en,uk",
      "--root",
      root,
    ]);

    assert.equal(result.status, 0, result.stderr);

    const { pixels } = read(root, withIsland);
    const expected = read(root, without).pixels;
    let showing = 0;

    // Both screens are grey, so a pixel's red says it all. One level of 255 is
    // the frame's anti-aliased edge over a black pixel instead of a nearly
    // black one: nothing anyone can see.
    for (let at = 0; at < pixels.length; at += 4) {
      if (Math.abs(pixels[at] - expected[at]) > 1) {
        showing += 1;
      }
    }

    assert.equal(showing, 0, "pixels of the simulator's island showing");
  });

  void test("frames the same Bare screenshot into the same bytes", () => {
    const root = framedCopy();

    const result = run([
      "frame",
      "--scenes",
      "library",
      "--languages",
      "en",
      "--root",
      root,
    ]);

    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(
      fs.readFileSync(path.join(root, framedPath("en-US", "library"))),
      fs.readFileSync(path.join(framedRoot, framedPath("en-US", "library")))
    );
  });

  void test("refuses a Bare screenshot it would have to resize or repair, writing nothing", () => {
    const root = tempDir();
    const scenes = ["library", "plan-detail", "arnold-warmup"];
    const valid = encodePng(pattern(0), { level: 1 });
    const corrupt = Buffer.from(valid);
    corrupt[40] = 255 - corrupt[40];
    const translucent = pattern(1);
    translucent.pixels[(5 * BARE[0] + 7) * 4 + 3] = 128;

    const broken = [
      ["en-US", "library", encodePng(pattern(0, [1205, 2622]), { level: 1 })],
      [
        "en-US",
        "plan-detail",
        encodePng(pattern(0, [2622, 1206]), { level: 1 }),
      ],
      ["en-US", "arnold-warmup", "not a PNG"],
      ["uk-UA", "library", corrupt],
      ["uk-UA", "plan-detail", encodePng(translucent, { level: 1 })],
    ];

    for (const [folder, scene, bytes] of broken) {
      write(root, barePath(folder, scene), bytes);
    }

    const result = run([
      "frame",
      "--scenes",
      scenes.join(","),
      "--languages",
      "en,uk",
      "--root",
      root,
    ]);

    assert.equal(result.status, 1, result.stderr);
    assert.equal(
      fs.existsSync(path.join(root, "marketing/screenshots/framed")),
      false
    );

    const json = JSON.parse(result.stdout);
    assert.equal(json.ok, false);

    const expected = [
      [
        "en-US",
        "library",
        /1205×2622; a Bare screenshot is exactly 1206×2622, never resized/u,
      ],
      [
        "en-US",
        "plan-detail",
        /landscape \(2622×1206\); a Bare screenshot is portrait 1206×2622/u,
      ],
      ["en-US", "arnold-warmup", /doesn't decode as a PNG: no PNG signature/u],
      [
        "uk-UA",
        "library",
        /doesn't decode as a PNG: a chunk's CRC doesn't match/u,
      ],
      [
        "uk-UA",
        "plan-detail",
        /1 transparent pixel, first at \(7, 5\); a Bare screenshot is fully opaque/u,
      ],
      ["uk-UA", "arnold-warmup", /^missing$/u],
    ];

    for (const [folder, scene, problem] of expected) {
      const capture = captureOf(json, folder, scene);
      assert.equal(capture.ok, false);
      assert.match(capture.bare.problems.join("\n"), problem);
      assert.deepEqual(capture.framed.problems, [
        "not framed: its Bare screenshot is refused",
      ]);
      assert.equal(capture.framed.sha256, null);
      assert.match(result.stderr, new RegExp(barePath(folder, scene), "u"));
    }
  });
});

void describe("check", () => {
  void test("passes the framed set, with each file's hash by Scene and App language", () => {
    const result = check(framedRoot);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    assert.equal(result.json.ok, true);
    assert.deepEqual(result.json.problems, []);
    assert.deepEqual(
      result.json.captures.map((/** @type {any} */ capture) => [
        capture.appLanguage,
        capture.folder,
        capture.scene,
      ]),
      [
        ["en", "en-US", "plan-detail"],
        ["en", "en-US", "library"],
        ["uk", "uk-UA", "plan-detail"],
        ["uk", "uk-UA", "library"],
      ]
    );

    for (const capture of result.json.captures) {
      for (const file of [capture.bare, capture.framed]) {
        assert.deepEqual(file.problems, []);
        assert.equal(
          file.sha256,
          crypto
            .createHash("sha256")
            .update(fs.readFileSync(path.join(framedRoot, file.path)))
            .digest("hex")
        );
      }
    }
  });

  void test("a missing pair half, and anything outside the collection", () => {
    const root = framedCopy();
    fs.rmSync(path.join(root, barePath("en-US", "library")));
    fs.rmSync(path.join(root, framedPath("uk-UA", "plan-detail")));
    write(root, "marketing/screenshots/iphone/en-US/history.png", "old");
    write(root, "marketing/screenshots/framed/uk-UA/library.jpg", "copy");
    write(root, "marketing/screenshots/framed/fr-CA/library.png", "other");
    write(
      root,
      "marketing/screenshots/iphone/uk-UA/drafts/library.png",
      "draft"
    );
    // Another pair of the collection, which this selection doesn't check.
    write(root, "marketing/screenshots/iphone/fr-FR/library.png", "unchecked");
    write(root, "marketing/screenshots/iphone/notes.txt", "notes");
    write(root, "marketing/screenshots/iphone/uk-UA/.DS_Store", "");

    const result = check(root);

    assert.equal(result.status, 1);
    assert.equal(result.json.ok, false);
    assert.deepEqual(captureOf(result.json, "en-US", "library").bare, {
      path: barePath("en-US", "library"),
      problems: ["missing"],
      sha256: null,
    });
    assert.deepEqual(
      captureOf(result.json, "uk-UA", "plan-detail").framed.problems,
      ["missing"]
    );
    assert.equal(captureOf(result.json, "en-US", "plan-detail").ok, true);
    assert.deepEqual(result.json.problems, [
      "marketing/screenshots/iphone/en-US/history.png: unexpected, not one of the Scenes",
      "marketing/screenshots/iphone/notes.txt: unexpected file, not an App language's folder",
      "marketing/screenshots/iphone/uk-UA/drafts: unexpected, not one of the Scenes",
      "marketing/screenshots/framed/fr-CA: unexpected folder, not an App language's folder",
      "marketing/screenshots/framed/uk-UA/library.jpg: unexpected, not one of the Scenes",
    ]);
    assert.match(result.stderr, /iphone\/en-US\/library\.png: missing/u);
  });

  void test("a Framed screenshot whose screen moved, changed or came from another pair, or whose exterior isn't clear", () => {
    const root = framedCopy();

    // Built from the other Scene's Bare screenshot, before that's broken below.
    fs.copyFileSync(
      path.join(root, framedPath("en-US", "plan-detail")),
      path.join(root, framedPath("uk-UA", "library"))
    );

    // Shifted one pixel to the right.
    edit(root, framedPath("en-US", "plan-detail"), (pixels, width) => {
      const copy = new Uint8Array(pixels);

      for (let y = 0; y < FRAMED[1]; y += 1) {
        for (let x = 1; x < width; x += 1) {
          pixels.set(
            copy.subarray((y * width + x - 1) * 4, (y * width + x) * 4),
            (y * width + x) * 4
          );
        }
      }
    });

    // One screen pixel changed.
    edit(root, framedPath("en-US", "library"), (pixels, width) => {
      pixels[((OFFSET + 1000) * width + OFFSET + 500) * 4] += 1;
    });

    // An opaque pixel in the exterior's corner.
    edit(root, framedPath("uk-UA", "plan-detail"), (pixels) => {
      pixels.set([255, 0, 0, 255], 0);
    });

    const result = check(root);

    assert.equal(result.status, 1);
    assert.deepEqual(result.json.problems, []);

    const problems = (
      /** @type {string} */ folder,
      /** @type {string} */ scene
    ) => captureOf(result.json, folder, scene).framed.problems.join("\n");

    assert.match(
      problems("en-US", "plan-detail"),
      /its screen is shifted by \(1, 0\) px from where the frame puts it/u
    );
    assert.match(
      problems("en-US", "library"),
      /its screen doesn't show the Bare screenshot: 1 pixel, first at \(500, 1000\) of the screen differ/u
    );
    assert.equal(
      problems("uk-UA", "plan-detail"),
      "its exterior isn't transparent: 1 pixel, first at (0, 0)"
    );
    assert.match(
      problems("uk-UA", "library"),
      /its screen is marketing\/screenshots\/iphone\/en-US\/plan-detail\.png, another pair's Bare screenshot/u
    );

    for (const [folder, scene] of PAIRS) {
      assert.deepEqual(captureOf(result.json, folder, scene).bare.problems, []);
    }
  });

  void test("a Framed screenshot without its island or reflection, and a clear exterior of any colour", () => {
    const root = framedCopy();

    const overlay = decodePng(
      fs.readFileSync(
        fileURLToPath(
          new URL("../marketing/screenshots/frame/overlay.png", import.meta.url)
        )
      )
    );

    // The first pixel of the glass reflection: white, partly over the bezel.
    let reflection = 0;

    while (!(
      overlay.pixels[reflection + 3] > 0 && overlay.pixels[reflection] === 255
    )) {
      reflection += 4;
    }

    const at = reflection / 4;

    // The exterior's corner in red at alpha 0, which is still transparent.
    edit(root, framedPath("en-US", "library"), (pixels) => {
      pixels.set([255, 0, 0, 0], 0);
    });

    // The island's middle shows the screen.
    edit(root, framedPath("en-US", "plan-detail"), (pixels, width) => {
      pixels.set([200, 100, 50, 255], ((OFFSET + 80) * width + 666) * 4);
    });

    // The reflection's first pixel is plain glass.
    edit(root, framedPath("uk-UA", "library"), (pixels) => {
      pixels.set([6, 6, 8, 255], reflection);
    });

    const result = check(root);

    assert.equal(result.status, 1);
    assert.equal(captureOf(result.json, "en-US", "library").ok, true);
    assert.deepEqual(
      captureOf(result.json, "en-US", "plan-detail").framed.problems,
      [
        "its band, bezel, island or reflection isn't the device frame's: 1 pixel, first at (666, 143) differ",
      ]
    );
    assert.deepEqual(
      captureOf(result.json, "uk-UA", "library").framed.problems,
      [
        `its band, bezel, island or reflection isn't the device frame's: 1 pixel, first at (${at % FRAMED[0]}, ${Math.floor(at / FRAMED[0])}) differ`,
      ]
    );
  });

  void test("a Framed screenshot that's corrupt, the wrong size or has no alpha channel", () => {
    const root = framedCopy();
    const framed = read(root, framedPath("en-US", "library"));

    const bytes = fs.readFileSync(
      path.join(root, framedPath("en-US", "plan-detail"))
    );

    write(root, framedPath("en-US", "plan-detail"), bytes.subarray(0, -20));
    write(root, framedPath("en-US", "library"), encodeRgb(framed));
    write(
      root,
      framedPath("uk-UA", "plan-detail"),
      encodePng(pattern(2, [1331, 2748]), { level: 1 })
    );
    write(
      root,
      framedPath("uk-UA", "library"),
      encodePng(pattern(3), { level: 1 })
    );

    const result = check(root);

    assert.equal(result.status, 1);

    const problems = (
      /** @type {string} */ folder,
      /** @type {string} */ scene
    ) => captureOf(result.json, folder, scene).framed.problems;

    assert.match(
      problems("en-US", "plan-detail")[0],
      /^doesn't decode as a PNG: /u
    );
    assert.deepEqual(problems("en-US", "library"), [
      "no alpha channel; a Framed screenshot's exterior is transparent",
    ]);
    assert.deepEqual(problems("uk-UA", "plan-detail"), [
      "1331×2748; a Framed screenshot is exactly 1332×2748, never resized",
    ]);
    assert.deepEqual(problems("uk-UA", "library"), [
      "1206×2622; a Framed screenshot is exactly 1332×2748, never resized",
    ]);
  });

  void test("two pairs with the same pixels", () => {
    const root = framedCopy();

    for (const half of [barePath, framedPath]) {
      fs.copyFileSync(
        path.join(root, half("uk-UA", "library")),
        path.join(root, half("uk-UA", "plan-detail"))
      );
    }

    const result = check(root);

    assert.equal(result.status, 1);
    assert.deepEqual(
      captureOf(result.json, "uk-UA", "plan-detail").bare.problems,
      [`same pixels as ${barePath("uk-UA", "library")}`]
    );
    assert.deepEqual(captureOf(result.json, "uk-UA", "library").bare.problems, [
      `same pixels as ${barePath("uk-UA", "plan-detail")}`,
    ]);
    assert.equal(captureOf(result.json, "en-US", "library").ok, true);
  });

  void test("a full check expects every Scene in every App language", () => {
    const result = check(framedRoot, []);

    assert.equal(result.status, 1);
    assert.equal(result.json.captures.length, 150);
    assert.equal(
      result.json.captures.filter((/** @type {any} */ capture) => capture.ok)
        .length,
      4
    );
    assert.deepEqual(captureOf(result.json, "ko-KR", "library").bare.problems, [
      "missing",
    ]);
  });
});

void describe("commands", () => {
  void test("refuses --root on plan, and an unknown selector before reading anything", () => {
    assert.equal(run(["plan", "--root", tempDir()]).status, 2);
    assert.equal(run(["frame", "--root", ""]).status, 2);
    assert.equal(run(["draw"]).status, 2);

    const result = run(["check", "--scenes", "librray", "--root", tempDir()]);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /--scenes: unknown Scene "librray"/u);
  });
});
