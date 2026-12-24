/// <reference types="node" />
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(
  new URL("marketing-screenshots.mjs", import.meta.url)
);

const CONFIG = fileURLToPath(
  new URL("../marketing/screenshots/selection.json", import.meta.url)
);

const SCENES = [
  "bench-press",
  "plan-detail",
  "arnold-plan-proposal",
  "arnold-warmup",
  "library",
  "exercise-barbell-bent-over-row",
  "exercise-cable-bar-curl",
  "exercise-kettlebell-single-arm-row",
  "exercise-machine-pulldown",
  "workout-tab",
];

// App language, source folder (the device language and region) and Listing
// locale, in Fitme's App language order.
const LANGUAGES = [
  ["en", "en-US", "en-US"],
  ["uk", "uk-UA", "uk"],
  ["es", "es-ES", "es-ES"],
  ["ca", "ca-ES", "ca"],
  ["fr", "fr-FR", "fr-FR"],
  ["de", "de-DE", "de-DE"],
  ["it", "it-IT", "it"],
  ["pt-BR", "pt-BR", "pt-BR"],
  ["pt-PT", "pt-PT", "pt-PT"],
  ["pl", "pl-PL", "pl"],
  ["zh-Hans", "zh-Hans-CN", "zh-Hans"],
  ["zh-Hant", "zh-Hant-TW", "zh-Hant"],
  ["ja", "ja-JP", "ja"],
  ["ko", "ko-KR", "ko"],
  ["nl", "nl-NL", "nl-NL"],
];

// The November 2026 collection's names: a new Scene reusing one would show as
// a changed image rather than a removal and an addition.
const NOVEMBER_SCENES = new Set([
  "arnold-generated-plan",
  "arnold-model-picker",
  "arnold-plan-change",
  "exercise-progress",
  "exercise-video",
  "history",
  "next-workout",
  "update-plan",
  "workout-log-set",
  "workout-summary-prs",
]);

/** @type {string[]} */
const tempDirs = [];

after(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { force: true, recursive: true });
  }
});

const tempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "marketing-screenshots-"));
  tempDirs.push(dir);

  return dir;
};

/**
 * Runs the public command, from a scratch directory with an empty environment
 * but PATH, so nothing it needs comes from the checkout's working directory, a
 * secret or a device.
 * @param {string[]} args Command arguments.
 */
const run = (args) =>
  spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: tempDir(),
    encoding: "utf-8",
    env: { PATH: process.env.PATH ?? "" },
  });

/** @param {string[]} args Arguments after `plan`. */
const plan = (args = []) => {
  const result = run(["plan", ...args]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");

  return JSON.parse(result.stdout);
};

/** @param {string[]} args Arguments after `plan`. */
const refused = (args) => {
  const result = run(["plan", ...args]);
  assert.equal(result.status, 1, result.stdout);
  assert.equal(result.stdout, "");

  return result.stderr;
};

/** @param {(config: any) => void} change Edits a copy of the committed config. */
const configWith = (change) => {
  const config = JSON.parse(fs.readFileSync(CONFIG, "utf-8"));
  change(config);
  const file = path.join(tempDir(), "selection.json");
  fs.writeFileSync(file, JSON.stringify(config));

  return file;
};

/**
 * @param {string} scene Scene id.
 * @param {string} folder Source folder.
 */
const pair = (scene, folder) => ({
  bare: `marketing/screenshots/iphone/${folder}/${scene}.png`,
  framed: `marketing/screenshots/framed/${folder}/${scene}.png`,
});

void describe("plan, everything selected", () => {
  void test("covers every Scene in every App language, 150 captures", () => {
    const result = plan();

    assert.equal(result.complete, true);
    assert.deepEqual(
      result.scenes.map((/** @type {any} */ scene) => scene.id),
      SCENES
    );
    assert.deepEqual(
      result.languages.map((/** @type {any} */ language) => [
        language.appLanguage,
        language.folder,
        language.listingLocale,
      ]),
      LANGUAGES
    );
    assert.equal(result.captures.length, 150);
  });

  void test("names both outputs of each capture after its Scene, in its language's folder", () => {
    const { captures } = plan();

    assert.deepEqual(
      captures.map((/** @type {any} */ capture) => ({
        appLanguage: capture.appLanguage,
        bare: capture.bare,
        folder: capture.folder,
        framed: capture.framed,
        scene: capture.scene,
      })),
      LANGUAGES.flatMap(([appLanguage, folder]) =>
        SCENES.map((scene) => ({
          appLanguage,
          folder,
          scene,
          ...pair(scene, folder),
        }))
      )
    );

    const paths = captures.flatMap((/** @type {any} */ capture) => [
      capture.bare,
      capture.framed,
    ]);

    assert.equal(new Set(paths).size, 300);
  });

  void test("reuses none of the November collection's filenames", () => {
    for (const scene of plan().scenes) {
      assert.ok(!NOVEMBER_SCENES.has(scene.id), scene.id);
    }
  });

  void test("names the Exercise each Exercise Scene shows by its slug", () => {
    const slugs = Object.fromEntries(
      plan().scenes.map((/** @type {any} */ scene) => [
        scene.id,
        scene.exerciseSlug,
      ])
    );

    assert.deepEqual(slugs, {
      "arnold-plan-proposal": undefined,
      "arnold-warmup": undefined,
      "bench-press": "barbell-bench-press",
      "exercise-barbell-bent-over-row": "barbell-bent-over-row",
      "exercise-cable-bar-curl": "cable-bar-curl",
      "exercise-kettlebell-single-arm-row": "kettlebell-single-arm-row",
      "exercise-machine-pulldown": "machine-pulldown",
      library: undefined,
      "plan-detail": undefined,
      "workout-tab": undefined,
    });
  });

  void test("keeps App language, device region, folder and Listing locale apart", () => {
    const languages = Object.fromEntries(
      plan().languages.map((/** @type {any} */ language) => [
        language.appLanguage,
        language,
      ])
    );

    assert.deepEqual(languages.ca, {
      appLanguage: "ca",
      deviceLanguage: "ca-ES",
      folder: "ca-ES",
      listingLocale: "ca",
      region: "ES",
    });
    assert.deepEqual(languages.uk, {
      appLanguage: "uk",
      deviceLanguage: "uk-UA",
      folder: "uk-UA",
      listingLocale: "uk",
      region: "UA",
    });
    assert.deepEqual(languages["pt-BR"], {
      appLanguage: "pt-BR",
      deviceLanguage: "pt-BR",
      folder: "pt-BR",
      listingLocale: "pt-BR",
      region: "BR",
    });
    assert.deepEqual(languages["pt-PT"], {
      appLanguage: "pt-PT",
      deviceLanguage: "pt-PT",
      folder: "pt-PT",
      listingLocale: "pt-PT",
      region: "PT",
    });
    assert.deepEqual(languages["zh-Hans"], {
      appLanguage: "zh-Hans",
      deviceLanguage: "zh-Hans-CN",
      folder: "zh-Hans-CN",
      listingLocale: "zh-Hans",
      region: "CN",
    });
    assert.deepEqual(languages["zh-Hant"], {
      appLanguage: "zh-Hant",
      deviceLanguage: "zh-Hant-TW",
      folder: "zh-Hant-TW",
      listingLocale: "zh-Hant",
      region: "TW",
    });
  });

  void test("treats empty filters, as a blank workflow input sends them, as omitted", () => {
    assert.deepEqual(plan(["--scenes", "", "--languages", " "]), plan());
  });

  void test("prints the same plan every time", () => {
    assert.equal(run(["plan"]).stdout, run(["plan"]).stdout);
  });
});

void describe("plan, a selection", () => {
  void test("one Scene in every App language", () => {
    const result = plan(["--scenes", "library"]);

    assert.equal(result.complete, false);
    assert.deepEqual(
      result.scenes.map((/** @type {any} */ scene) => scene.id),
      ["library"]
    );
    assert.equal(result.languages.length, 15);
    assert.deepEqual(
      result.captures.map((/** @type {any} */ capture) => capture.bare),
      LANGUAGES.map(([, folder]) => pair("library", folder).bare)
    );
  });

  void test("one App language with every Scene", () => {
    const result = plan(["--languages", "ca"]);

    assert.equal(result.complete, false);
    assert.equal(result.scenes.length, 10);
    assert.deepEqual(
      result.captures.map((/** @type {any} */ capture) => capture.framed),
      SCENES.map((scene) => pair(scene, "ca-ES").framed)
    );
  });

  void test("both filters select their cross product, in the full plan's order", () => {
    const result = plan([
      "--scenes",
      " exercise-cable-bar-curl,bench-press ",
      "--languages",
      "zh-Hant,pt-PT, zh-Hans,pt-BR",
    ]);

    assert.equal(result.complete, false);
    assert.deepEqual(
      result.captures.map((/** @type {any} */ capture) => [
        capture.appLanguage,
        capture.scene,
      ]),
      [
        ["pt-BR", "bench-press"],
        ["pt-BR", "exercise-cable-bar-curl"],
        ["pt-PT", "bench-press"],
        ["pt-PT", "exercise-cable-bar-curl"],
        ["zh-Hans", "bench-press"],
        ["zh-Hans", "exercise-cable-bar-curl"],
        ["zh-Hant", "bench-press"],
        ["zh-Hant", "exercise-cable-bar-curl"],
      ]
    );
  });

  void test("names each capture exactly as the full plan does", () => {
    const full = new Map(
      plan().captures.map((/** @type {any} */ capture) => [
        `${capture.appLanguage}/${capture.scene}`,
        capture,
      ])
    );

    for (const capture of plan([
      "--scenes",
      "arnold-warmup",
      "--languages",
      "uk",
    ]).captures) {
      assert.deepEqual(
        capture,
        full.get(`${capture.appLanguage}/${capture.scene}`)
      );
    }
  });

  void test("every Scene and every App language listed is complete", () => {
    const result = plan([
      "--scenes",
      SCENES.toReversed().join(","),
      "--languages",
      LANGUAGES.map(([appLanguage]) => appLanguage).join(","),
    ]);

    assert.equal(result.complete, true);
    assert.deepEqual(result, plan());
  });
});

void describe("plan, refused selectors", () => {
  void test("an unknown Scene, naming the known ones", () => {
    const stderr = refused(["--scenes", "library,history"]);

    assert.match(stderr, /--scenes: unknown Scene "history"/u);
    assert.match(stderr, /known: bench-press, plan-detail/u);
  });

  void test("a folder, device language or Listing locale given as an App language", () => {
    const stderr = refused([
      "--languages",
      "ca-ES,uk-UA,en-US,zh-Hant-TW,zh-Hans",
    ]);

    assert.match(
      stderr,
      /--languages: unknown App language "ca-ES" \(its folder; the App language is ca\)/u
    );
    assert.match(stderr, /"uk-UA" \(its folder; the App language is uk\)/u);
    assert.match(stderr, /"en-US" \(its folder; the App language is en\)/u);
    assert.match(
      stderr,
      /"zh-Hant-TW" \(its folder; the App language is zh-Hant\)/u
    );
    assert.doesNotMatch(stderr, /"zh-Hans"/u);
  });

  void test("a wrongly cased App language or Scene", () => {
    const stderr = refused(["--languages", "PT-br", "--scenes", "Library"]);

    assert.match(
      stderr,
      /--languages: unknown App language "PT-br" \(the App language is pt-BR\)/u
    );
    assert.match(stderr, /--scenes: unknown Scene "Library"/u);
  });

  void test("an empty item or a trailing comma", () => {
    assert.match(
      refused(["--scenes", "library,,plan-detail"]),
      /--scenes: empty item in "library,,plan-detail"/u
    );
    assert.match(
      refused(["--languages", "en,"]),
      /--languages: empty item in "en,"/u
    );
  });

  void test("a value listed twice", () => {
    assert.match(
      refused(["--languages", "en, uk,en"]),
      /--languages: "en" listed twice/u
    );
  });

  void test("a filter given twice", () => {
    const stderr = refused([
      "--scenes",
      "library",
      "--scenes",
      "plan-detail",
      "--languages",
      "en",
      "--languages",
      "uk",
    ]);

    assert.match(
      stderr,
      /--scenes: given 2 times; list the values once, comma-separated/u
    );
    assert.match(stderr, /--languages: given 2 times/u);
  });

  void test("every problem at once", () => {
    const stderr = refused(["--scenes", "nope", "--languages", "xx"]);

    assert.match(stderr, /unknown Scene "nope"/u);
    assert.match(stderr, /unknown App language "xx"/u);
  });

  void test("a usage error", () => {
    for (const args of [[], ["draw"], ["plan", "extra"], ["plan", "--nope"]]) {
      const result = run(args);
      assert.equal(result.status, 2, args.join(" "));
      assert.match(
        result.stderr,
        /Usage: node scripts\/marketing-screenshots\.mjs plan/u
      );
    }
  });
});

void describe("plan, the selection config", () => {
  void test("a supported App language without a mapping, with the entry it expects", () => {
    const stderr = refused([
      "--config",
      configWith((config) => {
        delete config.languages.ca;
        delete config.languages["zh-Hant"];
      }),
    ]);

    assert.match(stderr, /languages: no mapping for the App language ca/u);
    assert.match(
      stderr,
      /expected: "ca": \{ "folder": "<language>-<REGION>", "listingLocale": "<Listing locale>" \}/u
    );
    assert.match(stderr, /no mapping for the App language zh-Hant/u);
  });

  void test("a mapping for a language Fitme doesn't support", () => {
    assert.match(
      refused([
        "--config",
        configWith((config) => {
          config.languages.ru = { folder: "ru-RU", listingLocale: "ru" };
        }),
      ]),
      /languages\.ru: not an App language/u
    );
  });

  void test("a folder that resolves to another App language", () => {
    const stderr = refused([
      "--config",
      configWith((config) => {
        config.languages["pt-PT"].folder = "pt-BR";
        config.languages["zh-Hant"].folder = "zh-Hans-TW";
      }),
    ]);

    assert.match(
      stderr,
      /languages\.pt-PT\.folder: "pt-BR" is the App language pt-BR, not pt-PT/u
    );
    assert.match(
      stderr,
      /languages\.zh-Hant\.folder: "zh-Hans-TW" is the App language zh-Hans, not zh-Hant/u
    );
    assert.match(stderr, /folder "pt-BR" used by pt-BR and pt-PT/u);
  });

  void test("a folder without a region", () => {
    assert.match(
      refused([
        "--config",
        configWith((config) => {
          config.languages.ca.folder = "ca";
        }),
      ]),
      /languages\.ca\.folder: "ca" is not a <language>-<REGION> tag/u
    );
  });

  void test("a Listing locale the Store listing hasn't got, or one shared", () => {
    const stderr = refused([
      "--config",
      configWith((config) => {
        config.languages.uk.listingLocale = "uk-UA";
        config.languages.it.listingLocale = "es-ES";
      }),
    ]);

    assert.match(
      stderr,
      /languages\.uk\.listingLocale: "uk-UA" is not a Listing locale of apps\/mobile\/store\.config\.json/u
    );
    assert.match(stderr, /Listing locale "es-ES" used by es and it/u);
  });

  void test("a Scene id that isn't a filename, listed twice, or a bad Exercise slug", () => {
    const stderr = refused([
      "--config",
      configWith((config) => {
        config.scenes[0].id = "Bench Press";
        config.scenes[2].id = "plan-detail";
        config.scenes[5].exerciseSlug = "Barbell Row";
      }),
    ]);

    assert.match(
      stderr,
      /scenes\[0\]\.id: "Bench Press" is not a kebab-case id/u
    );
    assert.match(stderr, /scenes\[2\]\.id: "plan-detail" listed twice/u);
    assert.match(
      stderr,
      /scenes\[5\]\.exerciseSlug: "Barbell Row" is not an Exercise slug/u
    );
  });

  void test("a config that isn't one", () => {
    const missing = path.join(tempDir(), "missing.json");
    assert.match(refused(["--config", missing]), /missing\.json: can't read/u);

    const broken = path.join(tempDir(), "broken.json");
    fs.writeFileSync(broken, "{");
    assert.match(refused(["--config", broken]), /broken\.json: not JSON/u);

    assert.match(
      refused([
        "--config",
        configWith((config) => {
          config.scenes = {};
          config.extra = true;
        }),
      ]),
      /scenes: not a list of Scenes[\s\S]*extra: unknown key/u
    );
  });
});
