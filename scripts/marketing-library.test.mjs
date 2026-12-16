/// <reference types="node" />
/// <reference lib="es2023.array" />
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { loadSnapshot, serveMedia } from "./marketing-library.mjs";

// Everything here is made up: the repository is public, so no test holds the
// private Library's text or media (every slug is `example-…`, but the five the
// committed run plan names, whose fixtures are made up too).

const SCRIPT = fileURLToPath(new URL("marketing-library.mjs", import.meta.url));

const PLAN_SCRIPT = fileURLToPath(
  new URL("marketing-screenshots.mjs", import.meta.url)
);

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));

/** @type {string[]} */
const tempDirs = [];

after(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { force: true, recursive: true });
  }
});

const tempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "marketing-library-"));
  tempDirs.push(dir);

  return dir;
};

/**
 * @param {string} cwd Repository.
 * @param {string[]} args git arguments.
 */
const git = (cwd, args) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf-8",
    env: {
      GIT_AUTHOR_DATE: "2026-12-13T12:00:00Z",
      GIT_AUTHOR_EMAIL: "fixtures@example.com",
      GIT_AUTHOR_NAME: "Fixtures",
      GIT_COMMITTER_DATE: "2026-12-13T12:00:00Z",
      GIT_COMMITTER_EMAIL: "fixtures@example.com",
      GIT_COMMITTER_NAME: "Fixtures",
      PATH: process.env.PATH ?? "",
    },
  }).trim();

/** @param {Buffer} bytes Content. */
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** @param {Buffer} bytes The media's content. */
const pointer = (bytes) =>
  `version https://git-lfs.github.com/spec/v1\noid sha256:${sha256(bytes)}\nsize ${bytes.length}\n`;

/**
 * Made-up text for one App language.
 * @param {string} name The Exercise's name in it.
 */
const text = (name) => ({
  benefits: [`${name} benefit`],
  common_mistakes: [`${name} mistake`],
  long_description: `${name}, at length.`,
  name,
  short_description: `${name}, briefly.`,
  steps: [`${name} step`],
  tags: [],
  use_cases: [],
});

/**
 * @typedef {{names: Record<string, string>, thumbnail?: Buffer | string, video?: Buffer | string}} FixtureExercise
 * `thumbnail` and `video`: content committed as its LFS pointer, a string
 * committed as it is (a malformed pointer), or the default made-up content.
 */

/**
 * Writes the Exercises into a library working tree, LFS pointers for media.
 * @param {string} dir The working tree.
 * @param {Record<string, FixtureExercise>} exercises By slug.
 * @param {Map<string, Buffer>} media Collects the content by oid.
 */
const writeExercises = (dir, exercises, media) => {
  for (const [slug, exercise] of Object.entries(exercises)) {
    const folder = path.join(dir, "exercises", slug);
    fs.rmSync(folder, { force: true, recursive: true });
    fs.mkdirSync(path.join(folder, "locales"), { recursive: true });
    fs.writeFileSync(
      path.join(folder, "exercise.json"),
      JSON.stringify({
        aliases: [],
        difficulty: "beginner",
        equipment: ["bodyweight"],
        movement_patterns: ["push"],
        muscle_groups: ["chest"],
        secondary_muscle_groups: [],
      })
    );

    for (const [language, name] of Object.entries(exercise.names)) {
      fs.writeFileSync(
        path.join(folder, "locales", `${language}.json`),
        JSON.stringify(text(name))
      );
    }

    for (const [file, value] of [
      ["thumbnail.jpg", exercise.thumbnail ?? Buffer.from(`jpeg ${slug}`)],
      ["video.mp4", exercise.video ?? Buffer.from(`mp4 ${slug} `.repeat(40))],
    ]) {
      if (typeof value === "string") {
        fs.writeFileSync(path.join(folder, String(file)), value);
      } else if (Buffer.isBuffer(value)) {
        media.set(sha256(value), value);
        fs.writeFileSync(path.join(folder, String(file)), pointer(value));
      }
    }
  }
};

/**
 * A made-up fitme-library repository, one commit holding `exercises`.
 * @param {Record<string, FixtureExercise>} exercises By slug.
 */
const fixtureLibrary = (exercises) => {
  const dir = tempDir();
  /** @type {Map<string, Buffer>} */
  const media = new Map();
  git(dir, ["init", "-q", "-b", "main"]);
  writeExercises(dir, exercises, media);
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "-m", "Exercises"]);

  return {
    dir,
    media,
    revision: git(dir, ["rev-parse", "HEAD"]),
    /**
     * Commits changes to some Exercises; the new revision.
     * @param {Record<string, FixtureExercise>} changed By slug.
     */
    commit: (changed) => {
      writeExercises(dir, changed, media);
      git(dir, ["add", "-A"]);
      git(dir, ["commit", "-q", "-m", "Change"]);

      return git(dir, ["rev-parse", "HEAD"]);
    },
  };
};

/**
 * A loopback stand-in for the public media bucket: `/<slug>/<oid>.<ext>`
 * answers the content with that oid, unless `answers` overrides it.
 * @param {Map<string, Buffer>} media Content by oid.
 * @param {(response: http.ServerResponse, count: number) => boolean} [intercept] Handle a request instead of serving its bytes.
 */
const mediaHost = async (media, intercept) => {
  /** @type {string[]} */
  const requests = [];
  /** @type {Map<string, Buffer | number>} By oid: other bytes, or a status. */
  const answers = new Map();

  const server = http.createServer((request, response) => {
    const url = request.url ?? "";
    requests.push(url);

    if (intercept?.(response, requests.length)) {
      return;
    }

    const oid = /\/([0-9a-f]{64})\.\w+$/u.exec(url)?.[1] ?? "";
    const answer = answers.get(oid) ?? media.get(oid) ?? 404;

    if (typeof answer === "number") {
      response.writeHead(answer).end();
    } else {
      response.writeHead(200).end(answer);
    }
  });

  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(undefined));
  });
  after(() => server.close());
  const address = server.address();

  const port =
    address !== null && typeof address === "object" ? address.port : 0;

  return { answers, requests, url: `http://127.0.0.1:${port}/library` };
};

/**
 * The committed run plan for a selection, written to a file.
 * @param {string[]} args `plan` filters.
 */
const planFile = (args) => {
  const result = spawnSync(process.execPath, [PLAN_SCRIPT, "plan", ...args], {
    encoding: "utf-8",
  });

  assert.equal(result.status, 0, result.stderr);
  const file = path.join(tempDir(), "plan.json");
  fs.writeFileSync(file, result.stdout);

  return file;
};

/**
 * @param {string} revision The pinned revision.
 * @returns {string} A pin file.
 */
const pinFile = (revision) => {
  const file = path.join(tempDir(), "library.json");
  fs.writeFileSync(
    file,
    JSON.stringify({ repository: "example/fitme-library", revision })
  );

  return file;
};

/** @param {unknown} requests Scene requests. */
const requestsFile = (requests) => {
  const file = path.join(tempDir(), "requests.json");
  fs.writeFileSync(file, JSON.stringify(requests));

  return file;
};

/**
 * Runs the public command with an empty environment but PATH, from a scratch
 * directory, without blocking the media host in this process.
 * @param {string[]} args Command arguments.
 * @returns {Promise<{status: number, stderr: string, stdout: string}>} The result.
 */
const run = (args) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], {
      cwd: tempDir(),
      env: { PATH: process.env.PATH ?? "" },
    });

    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf-8").on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf-8").on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("close", (status) => {
      resolve({ status: status ?? -1, stderr, stdout });
    });
  });

/**
 * @typedef {{cache?: string, library: {dir: string, revision: string}, mediaUrl?: string, out?: string, plan: string, requests?: unknown, revision?: string}} PrepareOptions
 */

/** @param {PrepareOptions} options What to prepare. */
const prepareArgs = ({
  cache = tempDir(),
  library,
  mediaUrl,
  out = path.join(tempDir(), "snapshot"),
  plan,
  requests,
  revision = library.revision,
}) => [
  "prepare",
  "--plan",
  plan,
  "--source",
  library.dir,
  "--pin",
  pinFile(revision),
  "--cache",
  cache,
  "--out",
  out,
  ...(mediaUrl === undefined ? [] : ["--media-url", mediaUrl]),
  ...(requests === undefined ? [] : ["--requests", requestsFile(requests)]),
];

/** @param {PrepareOptions} options What to prepare. */
const prepare = async (options) => {
  const out = options.out ?? path.join(tempDir(), "snapshot");
  const result = await run(prepareArgs({ ...options, out }));
  assert.equal(result.status, 0, result.stderr);

  return {
    bundle: JSON.parse(fs.readFileSync(path.join(out, "bundle.json"), "utf-8")),
    manifest: JSON.parse(
      fs.readFileSync(path.join(out, "manifest.json"), "utf-8")
    ),
    out,
    stdout: result.stdout,
  };
};

/** @param {PrepareOptions} options What to prepare. */
const refused = async (options) => {
  const result = await run(prepareArgs(options));
  assert.equal(result.status, 1, result.stdout);

  return result.stderr;
};

/**
 * `count` Exercises `example-<n>`, named in English only.
 * @param {number} count How many.
 * @returns {Record<string, FixtureExercise>} By slug.
 */
const englishOnly = (count) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, index) => [
      `example-${String(index).padStart(2, "0")}`,
      { names: { en: `Example ${String(index).padStart(2, "0")}` } },
    ])
  );

/**
 * The first page for a language, as the in-memory Library sorts it (name in
 * the language's collation, then slug), worked out by hand for each case.
 * @param {any} manifest The snapshot manifest.
 * @param {string} language App language.
 */
const firstPage = (manifest, language) => manifest.firstPages[language].slugs;

void describe("prepare: the Library Scene's first page", () => {
  void test("is each language's own first 20 by name, from the whole index, before pruning", async () => {
    // 25 Exercises: Latin names in English, Cyrillic in Ukrainian, ordered
    // differently, so each language's first page is a different 20.
    /** @type {Record<string, FixtureExercise>} */
    const exercises = {};

    for (let index = 0; index < 25; index += 1) {
      const n = String(index).padStart(2, "0");
      exercises[`example-${n}`] = {
        names: {
          en: `Example ${n}`,
          uk: `Приклад ${String(24 - index).padStart(2, "0")}`,
        },
      };
    }

    const library = fixtureLibrary(exercises);
    const host = await mediaHost(library.media);

    const { bundle, manifest } = await prepare({
      library,
      mediaUrl: host.url,
      plan: planFile(["--scenes", "library", "--languages", "en,uk"]),
    });

    const ascending = Array.from(
      { length: 20 },
      (_, index) => `example-${String(index).padStart(2, "0")}`
    );

    const descending = Array.from(
      { length: 20 },
      (_, index) => `example-${String(24 - index).padStart(2, "0")}`
    );

    assert.deepEqual(firstPage(manifest, "en"), ascending);
    assert.deepEqual(firstPage(manifest, "uk"), descending);
    assert.equal(manifest.firstPages.en.total, 25);
    assert.equal(manifest.firstPages.uk.total, 25);

    // Pruned to the two pages, which together cover all 25 here.
    assert.equal(bundle.version, 2);
    assert.deepEqual(
      bundle.exercises.map((/** @type {any} */ exercise) => exercise.slug),
      Object.keys(exercises)
    );
  });
  void test("ranks names trimmed, as the bundle schema reads them, and refuses a blank one", async () => {
    /** @type {Record<string, FixtureExercise>} */
    const exercises = englishOnly(20);
    exercises["example-zulu"] = { names: { en: " Zulu" } };
    const library = fixtureLibrary(exercises);
    const host = await mediaHost(library.media);
    const plan = planFile(["--scenes", "library", "--languages", "en"]);

    const { manifest } = await prepare({ library, mediaUrl: host.url, plan });

    assert.deepEqual(firstPage(manifest, "en"), Object.keys(englishOnly(20)));

    const blank = fixtureLibrary({
      ...englishOnly(2),
      "example-blank": { names: { en: "   " } },
    });

    const stderr = await refused({ library: blank, mediaUrl: host.url, plan });

    assert.match(stderr, /example-blank: no readable en name/u);
  });
});

void describe("prepare: regional orders and pruning", () => {
  void test("sorts the same names in each App language's own collation", async () => {
    const names = {
      "example-apfel": "Apfel",
      "example-armel": "Ärmel",
      "example-arm": "アーム",
      "example-luk": "Łuk",
      "example-lupa": "Lupa",
      "example-spring": "ばね",
      "example-yabluko": "Яблуко",
      "example-zeta": "Zeta",
    };

    const library = fixtureLibrary(
      Object.fromEntries(
        Object.entries(names).map(([slug, name]) => [
          slug,
          { names: { en: name, ja: name, pl: name, uk: name } },
        ])
      )
    );

    const host = await mediaHost(library.media);

    const { manifest } = await prepare({
      library,
      mediaUrl: host.url,
      plan: planFile(["--scenes", "library", "--languages", "en,uk,pl,ja"]),
    });

    const latin = ["example-apfel", "example-armel"];
    const japanese = ["example-arm", "example-spring"];

    assert.deepEqual(firstPage(manifest, "en"), [
      ...latin,
      "example-luk",
      "example-lupa",
      "example-zeta",
      "example-yabluko",
      ...japanese,
    ]);
    assert.deepEqual(firstPage(manifest, "uk"), [
      "example-yabluko",
      ...latin,
      "example-luk",
      "example-lupa",
      "example-zeta",
      ...japanese,
    ]);
    assert.deepEqual(firstPage(manifest, "pl"), [
      ...latin,
      "example-lupa",
      "example-luk",
      "example-zeta",
      "example-yabluko",
      ...japanese,
    ]);
    assert.deepEqual(firstPage(manifest, "ja"), [
      ...latin,
      "example-luk",
      "example-lupa",
      "example-zeta",
      ...japanese,
      "example-yabluko",
    ]);
  });

  void test("prunes to the first page and the requested Exercises, whose own order keeps that page first", async () => {
    const library = fixtureLibrary(englishOnly(30));
    const host = await mediaHost(library.media);

    const { bundle, manifest } = await prepare({
      library,
      mediaUrl: host.url,
      plan: planFile(["--scenes", "library,plan-detail", "--languages", "en"]),
      requests: { "plan-detail": { thumbnails: ["example-27", "example-03"] } },
    });

    const page = Array.from(
      { length: 20 },
      (_, index) => `example-${String(index).padStart(2, "0")}`
    );

    assert.deepEqual(firstPage(manifest, "en"), page);
    assert.equal(manifest.firstPages.en.total, 30);
    assert.deepEqual(manifest.scenes["plan-detail"], {
      thumbnails: ["example-27", "example-03"],
      videos: [],
    });
    assert.deepEqual(
      bundle.exercises.map((/** @type {any} */ exercise) => exercise.slug),
      [...page, "example-27"]
    );

    // The pruned bundle, sorted as the in-memory Library sorts it, answers
    // the same first page the whole index did.
    const collator = new Intl.Collator("en");

    const pruned = bundle.exercises
      .map((/** @type {any} */ exercise) => ({
        name: exercise.locales.en.name,
        slug: exercise.slug,
      }))
      .toSorted(
        (/** @type {any} */ a, /** @type {any} */ b) =>
          collator.compare(a.name, b.name) || collator.compare(a.slug, b.slug)
      )
      .slice(0, 20)
      .map((/** @type {any} */ row) => row.slug);

    assert.deepEqual(pruned, page);
  });

  void test("keeps each Exercise's bundle shape, English and the planned languages only", async () => {
    const library = fixtureLibrary({
      "example-one": { names: { de: "Eins", en: "One", fr: "Un", uk: "Один" } },
    });

    const host = await mediaHost(library.media);

    const { bundle } = await prepare({
      library,
      mediaUrl: host.url,
      plan: planFile(["--scenes", "plan-detail", "--languages", "uk"]),
      requests: { "plan-detail": { thumbnails: ["example-one"] } },
    });

    const [exercise] = bundle.exercises;
    const thumbnail = sha256(Buffer.from("jpeg example-one"));
    const video = sha256(Buffer.from("mp4 example-one ".repeat(40)));

    assert.deepEqual(exercise, {
      aliases: [],
      difficulty: "beginner",
      equipment: ["bodyweight"],
      locales: { en: text("One"), uk: text("Один") },
      movement_patterns: ["push"],
      muscle_groups: ["chest"],
      secondary_muscle_groups: [],
      slug: "example-one",
      thumbnail: { extension: "jpg", oid: thumbnail },
      video: { extension: "mp4", oid: video },
    });
  });

  void test("refuses a first page with an untranslated Exercise rather than show English", async () => {
    const library = fixtureLibrary({
      "example-one": { names: { en: "One", uk: "Один" } },
      "example-two": { names: { en: "Two" } },
    });

    const host = await mediaHost(library.media);

    const stderr = await refused({
      library,
      mediaUrl: host.url,
      plan: planFile(["--scenes", "library", "--languages", "en,uk"]),
    });

    assert.match(
      stderr,
      /example-two: no uk translation \(uk's first Library page\)/u
    );
    assert.doesNotMatch(stderr, /Один|Two/u);
    assert.deepEqual(host.requests, []);
  });
});

void describe("prepare: Scene requests", () => {
  void test("gives an Exercise Scene its own Exercise's thumbnail and video", async () => {
    const library = fixtureLibrary({
      "barbell-bench-press": { names: { en: "Example bench", uk: "Приклад" } },
      "example-extra": { names: { en: "Extra", uk: "Додатковий" } },
    });

    const host = await mediaHost(library.media);

    const { manifest, out } = await prepare({
      library,
      mediaUrl: host.url,
      plan: planFile(["--scenes", "bench-press", "--languages", "en,uk"]),
    });

    assert.deepEqual(manifest.scenes, {
      "bench-press": {
        thumbnails: ["barbell-bench-press"],
        videos: ["barbell-bench-press"],
      },
    });
    assert.deepEqual(manifest.firstPages, {});
    assert.deepEqual(
      manifest.media.map((/** @type {any} */ entry) => [
        entry.slug,
        entry.kind,
      ]),
      [
        ["barbell-bench-press", "thumbnail"],
        ["barbell-bench-press", "video"],
      ]
    );

    for (const entry of manifest.media) {
      const bytes = fs.readFileSync(path.join(out, entry.file));
      assert.equal(sha256(bytes), entry.oid);
      assert.equal(bytes.length, entry.size);
    }
  });

  void test("refuses an Exercise the revision hasn't got, naming the Scene", async () => {
    const library = fixtureLibrary({ "example-one": { names: { en: "One" } } });
    const host = await mediaHost(library.media);

    const stderr = await refused({
      library,
      mediaUrl: host.url,
      plan: planFile(["--scenes", "arnold-warmup", "--languages", "en"]),
      requests: { "arnold-warmup": { thumbnails: ["example-gone"] } },
    });

    assert.match(
      stderr,
      new RegExp(
        `example-gone: no such Exercise at revision ${library.revision.slice(0, 12)} \\(arnold-warmup\\)`,
        "u"
      )
    );
  });

  void test("refuses a requested Exercise missing a planned translation", async () => {
    const library = fixtureLibrary({ "example-one": { names: { en: "One" } } });
    const host = await mediaHost(library.media);

    const stderr = await refused({
      library,
      mediaUrl: host.url,
      plan: planFile(["--scenes", "plan-detail", "--languages", "en,ja"]),
      requests: { "plan-detail": { thumbnails: ["example-one"] } },
    });

    assert.match(stderr, /example-one: no ja translation \(plan-detail\)/u);
  });

  void test("refuses a Scene that shows Exercises with none requested", async () => {
    const library = fixtureLibrary({ "example-one": { names: { en: "One" } } });

    const stderr = await refused({
      library,
      plan: planFile([
        "--scenes",
        "plan-detail,arnold-warmup",
        "--languages",
        "en",
      ]),
      requests: { "arnold-warmup": { thumbnails: ["example-one"] } },
    });

    assert.match(stderr, /plan-detail: no Exercises requested/u);
    assert.doesNotMatch(stderr, /arnold-warmup: no Exercises requested/u);
  });

  void test("refuses a requested Exercise with no English, which the bundle requires", async () => {
    const library = fixtureLibrary({
      "example-one": { names: { uk: "Один" } },
    });

    const stderr = await refused({
      library,
      plan: planFile(["--scenes", "plan-detail", "--languages", "uk"]),
      requests: { "plan-detail": { thumbnails: ["example-one"] } },
    });

    assert.match(stderr, /example-one: no en translation \(plan-detail\)/u);
  });

  void test("refuses a planned translation it can't read rather than fall back to English", async () => {
    const library = fixtureLibrary({
      "barbell-bench-press": { names: { en: "Bench", uk: "Жим" } },
    });

    fs.writeFileSync(
      path.join(library.dir, "exercises/barbell-bench-press/locales/uk.json"),
      "{ not json"
    );
    git(library.dir, ["add", "-A"]);
    git(library.dir, ["commit", "-q", "-m", "Break uk"]);
    const host = await mediaHost(library.media);

    const stderr = await refused({
      library,
      mediaUrl: host.url,
      plan: planFile(["--scenes", "bench-press", "--languages", "en,uk"]),
      revision: git(library.dir, ["rev-parse", "HEAD"]),
    });

    assert.match(
      stderr,
      /barbell-bench-press: unreadable uk translation \(bench-press\)/u
    );
    assert.doesNotMatch(stderr, /not json/u);
    assert.deepEqual(host.requests, []);
  });

  void test("refuses requests for a Scene the selection hasn't got", async () => {
    const library = fixtureLibrary({ "example-one": { names: { en: "One" } } });

    const stderr = await refused({
      library,
      plan: planFile(["--scenes", "plan-detail", "--languages", "en"]),
      requests: { "plan-detials": { thumbnails: ["example-one"] } },
    });

    assert.match(stderr, /--requests: plan-detials: not a Scene of/u);
  });
});

void describe("prepare: media integrity and the cache", () => {
  void test("pauses the whole queue on 429 and retries only the throttled file", async () => {
    const library = fixtureLibrary(englishOnly(6));
    /** @type {number[]} */
    const times = [];

    const host = await mediaHost(library.media, (response, count) => {
      times.push(Date.now());

      if (count === 2) {
        response.writeHead(429, { "Retry-After": "2" }).end("private response");

        return true;
      }

      if (count === 3) {
        response.writeHead(429).end();

        return true;
      }

      return false;
    });

    const { stdout } = await prepare({
      library,
      mediaUrl: host.url,
      plan: planFile(["--scenes", "library", "--languages", "en"]),
    });

    assert.match(stdout, /6 downloaded/u);
    assert.equal(host.requests.length, 8);
    assert.equal(host.requests[1], host.requests[2]);
    assert.equal(host.requests[2], host.requests[3]);
    assert.ok(times[2] - times[1] >= 1950);
    assert.ok(times[3] - times[2] >= 1950);
  });

  void test("stops the queue when the bucket asks for too long a wait", async () => {
    const library = fixtureLibrary(englishOnly(6));

    const host = await mediaHost(library.media, (response) => {
      const later = new Date(Date.now() + 3_600_000).toUTCString();
      response.writeHead(429, { "Retry-After": later }).end("private response");

      return true;
    });

    const out = path.join(tempDir(), "snapshot");

    const stderr = await refused({
      library,
      mediaUrl: host.url,
      out,
      plan: planFile(["--scenes", "library", "--languages", "en"]),
    });

    assert.equal(host.requests.length, 1);
    assert.match(stderr, /rate limited.*HTTP 429/u);
    assert.doesNotMatch(stderr, /private response|127\.0\.0\.1/u);
    assert.ok(!fs.existsSync(out));
  });

  void test("downloads each oid once, then reuses the verified bytes across attempts and languages", async () => {
    const library = fixtureLibrary({
      "barbell-bench-press": { names: { en: "Bench", uk: "Жим" } },
    });

    const host = await mediaHost(library.media);
    const cache = tempDir();
    const plan = planFile(["--scenes", "bench-press", "--languages", "en,uk"]);

    const first = await prepare({ cache, library, mediaUrl: host.url, plan });
    assert.equal(host.requests.length, 2);
    assert.match(first.stdout, /2 downloaded, 0 from the cache/u);

    const second = await prepare({ cache, library, mediaUrl: host.url, plan });
    assert.equal(host.requests.length, 2);
    assert.match(second.stdout, /0 downloaded, 2 from the cache/u);
    assert.deepEqual(second.manifest, first.manifest);
  });

  void test("downloads only what a changed pin changed", async () => {
    const library = fixtureLibrary({
      "barbell-bench-press": { names: { en: "Bench" } },
    });

    const host = await mediaHost(library.media);
    const cache = tempDir();
    const plan = planFile(["--scenes", "bench-press", "--languages", "en"]);
    const before = await prepare({ cache, library, mediaUrl: host.url, plan });

    const newThumbnail = Buffer.from("jpeg, retaken");

    const revision = library.commit({
      "barbell-bench-press": {
        names: { en: "Bench" },
        thumbnail: newThumbnail,
      },
    });

    const changed = await prepare({
      cache,
      library,
      mediaUrl: host.url,
      plan,
      revision,
    });

    assert.equal(changed.manifest.revision, revision);
    assert.match(changed.stdout, /1 downloaded, 1 from the cache/u);
    assert.equal(
      changed.manifest.media.find(
        (/** @type {any} */ entry) => entry.kind === "thumbnail"
      ).oid,
      sha256(newThumbnail)
    );

    // The old pin still reads as it was, from the cache alone.
    const again = await prepare({ cache, library, plan });
    assert.deepEqual(again.manifest, before.manifest);
    assert.equal(host.requests.length, 3);
  });

  void test("refuses bytes that don't match the pinned digest, caching nothing", async () => {
    const library = fixtureLibrary({
      "barbell-bench-press": { names: { en: "Bench" } },
    });

    const host = await mediaHost(library.media);
    const cache = tempDir();
    const plan = planFile(["--scenes", "bench-press", "--languages", "en"]);
    const thumbnail = sha256(Buffer.from("jpeg barbell-bench-press"));
    host.answers.set(thumbnail, Buffer.from("not the thumbnail"));

    const stderr = await refused({ cache, library, mediaUrl: host.url, plan });

    assert.match(
      stderr,
      new RegExp(
        `barbell-bench-press: thumbnail sha256:${thumbnail.slice(0, 12)}: the downloaded bytes don't match the pinned digest`,
        "u"
      )
    );
    assert.doesNotMatch(stderr, /127\.0\.0\.1|http/u);
    assert.ok(!fs.existsSync(path.join(cache, thumbnail)));

    host.answers.delete(thumbnail);
    await prepare({ cache, library, mediaUrl: host.url, plan });
    assert.ok(fs.existsSync(path.join(cache, thumbnail)));
  });

  void test("refuses media the host hasn't got", async () => {
    const library = fixtureLibrary({
      "barbell-bench-press": { names: { en: "Bench" } },
    });

    const host = await mediaHost(library.media);
    const video = sha256(Buffer.from("mp4 barbell-bench-press ".repeat(40)));
    host.answers.set(video, 404);

    const stderr = await refused({
      library,
      mediaUrl: host.url,
      plan: planFile(["--scenes", "bench-press", "--languages", "en"]),
    });

    assert.equal(host.requests.length, 2);
    assert.match(
      stderr,
      new RegExp(
        `barbell-bench-press: video sha256:${video.slice(0, 12)}: not at the media URL \\(HTTP 404\\)`,
        "u"
      )
    );
  });

  void test("replaces a corrupt cached file with verified bytes", async () => {
    const library = fixtureLibrary({
      "barbell-bench-press": { names: { en: "Bench" } },
    });

    const host = await mediaHost(library.media);
    const cache = tempDir();
    const plan = planFile(["--scenes", "bench-press", "--languages", "en"]);
    const video = sha256(Buffer.from("mp4 barbell-bench-press ".repeat(40)));
    fs.writeFileSync(path.join(cache, video), "corrupt");

    const { out, stdout } = await prepare({
      cache,
      library,
      mediaUrl: host.url,
      plan,
    });

    assert.match(stdout, /2 downloaded/u);
    assert.equal(
      sha256(
        fs.readFileSync(
          path.join(out, `media/barbell-bench-press/${video}.mp4`)
        )
      ),
      video
    );
  });

  void test("uses the clone's checked-out LFS content when it matches, with no download", async () => {
    const bytes = Buffer.from("jpeg barbell-bench-press");
    const video = Buffer.from("mp4 barbell-bench-press ".repeat(40));

    const library = fixtureLibrary({
      "barbell-bench-press": { names: { en: "Bench" } },
    });

    const folder = path.join(library.dir, "exercises", "barbell-bench-press");
    fs.writeFileSync(path.join(folder, "thumbnail.jpg"), bytes);
    fs.writeFileSync(path.join(folder, "video.mp4"), video);

    const { stdout } = await prepare({
      library,
      plan: planFile(["--scenes", "bench-press", "--languages", "en"]),
    });

    assert.match(stdout, /0 downloaded, 0 from the cache, 2 from the source/u);
  });

  void test("refuses two pointers to one oid that disagree on its size", async () => {
    const shared = Buffer.from("jpeg shared");

    const library = fixtureLibrary({
      "example-one": { names: { en: "One" }, thumbnail: shared },
      "example-two": {
        names: { en: "Two" },
        thumbnail: pointer(shared).replace(
          `size ${shared.length}`,
          `size ${shared.length + 1}`
        ),
      },
    });

    const host = await mediaHost(library.media);

    const stderr = await refused({
      library,
      mediaUrl: host.url,
      plan: planFile(["--scenes", "plan-detail", "--languages", "en"]),
      requests: {
        "plan-detail": { thumbnails: ["example-one", "example-two"] },
      },
    });

    assert.match(
      stderr,
      new RegExp(
        `example-two: thumbnail sha256:${sha256(shared).slice(0, 12)}: pinned at ${shared.length + 1} bytes, but at ${shared.length} for example-one`,
        "u"
      )
    );
  });

  void test("refuses a malformed LFS pointer", async () => {
    const library = fixtureLibrary({
      "barbell-bench-press": {
        names: { en: "Bench" },
        thumbnail:
          "version https://git-lfs.github.com/spec/v1\noid sha256:nope\n",
      },
    });

    const stderr = await refused({
      library,
      plan: planFile(["--scenes", "bench-press", "--languages", "en"]),
    });

    assert.match(
      stderr,
      /barbell-bench-press: thumbnail\.jpg is a malformed Git LFS pointer/u
    );
  });

  void test("refuses media it can't find with no media URL", async () => {
    const library = fixtureLibrary({
      "barbell-bench-press": { names: { en: "Bench" } },
    });

    const stderr = await refused({
      library,
      plan: planFile(["--scenes", "bench-press", "--languages", "en"]),
    });

    assert.match(stderr, /not cached and no --media-url to download it from/u);
  });
});

void describe("prepare: the pinned revision and where files go", () => {
  void test("refuses a revision the clone hasn't got", async () => {
    const library = fixtureLibrary({ "example-one": { names: { en: "One" } } });

    const stderr = await refused({
      library,
      plan: planFile(["--scenes", "library", "--languages", "en"]),
      revision: "0".repeat(40),
    });

    assert.match(
      stderr,
      /--source: revision 000000000000 isn't in the clone; fetch it/u
    );
  });

  void test("refuses a pin that isn't a full commit id", async () => {
    const library = fixtureLibrary({ "example-one": { names: { en: "One" } } });

    const stderr = await refused({
      library,
      plan: planFile(["--scenes", "library", "--languages", "en"]),
      revision: library.revision.slice(0, 8),
    });

    assert.match(
      stderr,
      /revision must be a full 40-character lowercase commit id/u
    );
  });

  void test("commits a full pin of the private Library", () => {
    const pin = JSON.parse(
      fs.readFileSync(
        path.join(REPO_ROOT, "marketing/screenshots/library.json"),
        "utf-8"
      )
    );

    assert.equal(pin.repository, "kprovorov/fitme-library");
    assert.match(pin.revision, /^[0-9a-f]{40}$/u);
  });

  void test("keeps the snapshot and the cache out of this repository", async () => {
    const library = fixtureLibrary({ "example-one": { names: { en: "One" } } });
    const plan = planFile(["--scenes", "library", "--languages", "en"]);

    const outInside = await refused({
      library,
      out: path.join(REPO_ROOT, "node_modules", ".cache", "library-snapshot"),
      plan,
    });

    const cacheInside = await refused({
      cache: path.join(REPO_ROOT, "marketing"),
      library,
      plan,
    });

    const dotted = await refused({
      cache: path.join(REPO_ROOT, "..cache"),
      library,
      plan,
    });

    assert.match(dotted, /--cache: inside this repository/u);

    assert.match(outInside, /--out: inside this repository/u);
    assert.match(cacheInside, /--cache: inside this repository/u);
    assert.ok(
      !fs.existsSync(
        path.join(REPO_ROOT, "node_modules", ".cache", "library-snapshot")
      )
    );
  });

  void test("refuses a cache the snapshot would replace", async () => {
    const library = fixtureLibrary({ "example-one": { names: { en: "One" } } });
    const host = await mediaHost(library.media);
    const plan = planFile(["--scenes", "library", "--languages", "en"]);
    const out = path.join(tempDir(), "snapshot");

    const answers = await Promise.all(
      [out, path.join(out, "cache")].map((cache) =>
        refused({ cache, library, mediaUrl: host.url, out, plan })
      )
    );

    for (const stderr of answers) {
      assert.match(stderr, /--cache: inside --out/u);
    }

    assert.deepEqual(host.requests, []);
  });

  void test("writes through a linked --out into the directory it points at", async () => {
    const library = fixtureLibrary({ "example-one": { names: { en: "One" } } });
    const host = await mediaHost(library.media);
    const target = tempDir();
    const link = path.join(tempDir(), "snapshot");
    fs.symlinkSync(target, link);

    await prepare({
      library,
      mediaUrl: host.url,
      out: link,
      plan: planFile(["--scenes", "library", "--languages", "en"]),
    });

    assert.ok(fs.lstatSync(link).isSymbolicLink());
    assert.ok(fs.existsSync(path.join(target, "manifest.json")));
  });

  void test("refuses to write over a directory that isn't a snapshot", async () => {
    const library = fixtureLibrary({ "example-one": { names: { en: "One" } } });
    const out = tempDir();
    fs.writeFileSync(path.join(out, "keep.txt"), "mine");

    const stderr = await refused({
      library,
      out,
      plan: planFile(["--scenes", "library", "--languages", "en"]),
    });

    assert.match(stderr, /--out: not empty and not a snapshot/u);
    assert.ok(fs.existsSync(path.join(out, "keep.txt")));
  });
});

void describe("serving a snapshot", () => {
  /**
   * Serves a snapshot's media over loopback as the fixture server would.
   * @param {string} dir The snapshot.
   */
  const serve = async (dir) => {
    const snapshot = loadSnapshot(dir);

    const server = http.createServer((request, response) => {
      const found = snapshot.lookup(
        new URL(request.url ?? "", "http://localhost").pathname
      );

      if (found === null) {
        response.writeHead(404).end();
      } else {
        serveMedia(request, response, found);
      }
    });

    await new Promise((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve(undefined));
    });
    after(() => server.close());
    const address = server.address();

    const port =
      address !== null && typeof address === "object" ? address.port : 0;

    return { origin: `http://127.0.0.1:${port}`, snapshot };
  };

  void test("a failed range read carries the file error to the response", async () => {
    /** @type {any} */
    const response = new Writable();
    response.writeHead = () => response;

    const closed = new Promise((resolve) => {
      response.once("close", () => resolve(response.errored));
      response.on("error", () => undefined);
    });

    serveMedia(
      /** @type {any} */ ({ headers: { range: "bytes=0-" }, method: "GET" }),
      response,
      {
        contentType: "video/mp4",
        file: path.join(tempDir(), "gone.mp4"),
        size: 4,
      }
    );
    assert.match(String(await closed), /ENOENT/u);
  });

  void test("closes the file when the client goes away mid-response", async () => {
    const file = path.join(tempDir(), "video.mp4");
    fs.writeFileSync(file, Buffer.alloc(4 * 1024 * 1024, 1));
    /** @type {import("node:fs").ReadStream[]} */
    const opened = [];
    const original = fs.createReadStream;

    fs.createReadStream = (...args) => {
      const stream = original(...args);
      opened.push(stream);

      return stream;
    };

    try {
      /** @type {any} */
      const response = new Writable({
        highWaterMark: 1,
        write: () => undefined,
      });

      response.writeHead = () => response;

      serveMedia(
        /** @type {any} */ ({ headers: {}, method: "GET" }),
        response,
        { contentType: "video/mp4", file, size: 4 * 1024 * 1024 }
      );

      await new Promise((resolve) => {
        setImmediate(resolve);
      });
      response.destroy();
      await new Promise((resolve) => {
        setImmediate(resolve);
      });

      assert.equal(opened.length, 1);
      assert.ok(opened[0]?.destroyed);
    } finally {
      fs.createReadStream = original;
    }
  });

  void test("answers the app's media URLs, the thumbnail at any size, and nothing else", async () => {
    const library = fixtureLibrary({
      "barbell-bench-press": { names: { en: "Bench" } },
    });

    const host = await mediaHost(library.media);

    const { out } = await prepare({
      library,
      mediaUrl: host.url,
      plan: planFile(["--scenes", "bench-press", "--languages", "en"]),
    });

    const { origin, snapshot } = await serve(out);
    const thumbnail = Buffer.from("jpeg barbell-bench-press");
    const oid = sha256(thumbnail);

    assert.equal(snapshot.bundle.exercises[0].thumbnail.oid, oid);

    const sized = await fetch(
      `${origin}/storage/v1/render/image/public/library/barbell-bench-press/${oid}.jpg?width=150&height=150`
    );

    assert.equal(sized.status, 200);
    assert.equal(sized.headers.get("content-type"), "image/jpeg");
    assert.deepEqual(Buffer.from(await sized.arrayBuffer()), thumbnail);

    const object = await fetch(
      `${origin}/storage/v1/object/public/library/barbell-bench-press/${oid}.jpg`
    );

    assert.deepEqual(Buffer.from(await object.arrayBuffer()), thumbnail);

    const missing = [
      `/storage/v1/object/public/library/barbell-bench-press/${"0".repeat(64)}.jpg`,
      `/storage/v1/object/public/library/example-other/${oid}.jpg`,
      `/storage/v1/object/public/library/barbell-bench-press/${oid}.mp4`,
      "/manifest.json",
      "/bundle.json",
    ];

    const answers = await Promise.all(
      missing.map((pathname) => fetch(`${origin}${pathname}`))
    );

    assert.deepEqual(
      answers.map((answer) => answer.status),
      missing.map(() => 404)
    );
  });

  void test("serves video seekably: ranges, suffixes, HEAD and unsatisfiable ranges", async () => {
    const library = fixtureLibrary({
      "barbell-bench-press": { names: { en: "Bench" } },
    });

    const host = await mediaHost(library.media);

    const { out } = await prepare({
      library,
      mediaUrl: host.url,
      plan: planFile(["--scenes", "bench-press", "--languages", "en"]),
    });

    const { origin } = await serve(out);
    const video = Buffer.from("mp4 barbell-bench-press ".repeat(40));
    const url = `${origin}/storage/v1/object/public/library/barbell-bench-press/${sha256(video)}.mp4`;

    const whole = await fetch(url);
    assert.equal(whole.status, 200);
    assert.equal(whole.headers.get("accept-ranges"), "bytes");
    assert.equal(whole.headers.get("content-type"), "video/mp4");
    assert.deepEqual(Buffer.from(await whole.arrayBuffer()), video);

    const part = await fetch(url, { headers: { Range: "bytes=4-22" } });
    assert.equal(part.status, 206);
    assert.equal(
      part.headers.get("content-range"),
      `bytes 4-22/${video.length}`
    );
    assert.deepEqual(
      Buffer.from(await part.arrayBuffer()),
      video.subarray(4, 23)
    );

    const open = await fetch(url, { headers: { Range: "bytes=900-" } });
    assert.deepEqual(
      Buffer.from(await open.arrayBuffer()),
      video.subarray(900)
    );

    const suffix = await fetch(url, { headers: { Range: "bytes=-10" } });
    assert.deepEqual(
      Buffer.from(await suffix.arrayBuffer()),
      video.subarray(-10)
    );

    const head = await fetch(url, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("content-length"), String(video.length));

    const beyond = await fetch(url, {
      headers: { Range: `bytes=${video.length}-` },
    });

    assert.equal(beyond.status, 416);
    assert.equal(
      beyond.headers.get("content-range"),
      `bytes */${video.length}`
    );
  });
});
