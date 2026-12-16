/// <reference types="node" />
/// <reference lib="es2023.array" />

// The Library inputs of the marketing screenshots (project "Automate localized
// iPhone marketing screenshots", ADR 0031): a local snapshot of the private
// fitme-library at the revision pinned in marketing/screenshots/library.json,
// holding only what a run plan's Scenes show, with every media file checked
// against that revision's Git LFS oid.
//
// Usage: node scripts/marketing-library.mjs prepare --plan <plan.json>
//        --source <fitme-library clone> --out <dir> [--cache <dir>]
//        [--media-url <base>] [--requests <file>] [--pin <file>]
//
// - The plan is `node scripts/marketing-screenshots.mjs plan`'s output.
// - The source is a git clone of fitme-library holding the pinned revision,
//   checked out or not, with LFS pointers only: everything is read from the
//   revision's objects, never from the working tree's text.
// - Requests name the Exercises a Scene shows beyond its own `exerciseSlug`:
//   `{ "<Scene id>": { "thumbnails": [slugs], "videos": [slugs] } }`. The
//   Library Scene needs none: its rows are each language's first page.
// - Media comes from the cache, from the source's working tree when its LFS
//   content is checked out, or from `--media-url` (the public `library`
//   bucket, `<base>/<slug>/<oid>.<ext>`), and is used only once its sha256 and
//   size match the pinned pointer. The cache is keyed by oid, so bytes are
//   reused across attempts, App languages and pins.
//
// The snapshot (`--out`) holds bundle.json, the bundle's version 2 shape
// pruned to the Exercises needed, manifest.json and media/. It and the cache
// hold private Library content: both must be outside this repository (the
// command refuses otherwise) and never in a shared cache or an artifact.
// Errors name slugs, App languages, media kinds and short oids only, never
// the Library's text, a URL or what git or the media host said.
//
// Node built-ins only: the scripts' CI job runs with no install.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

/**
 * @typedef {{revision: string, repository: string}} Pin
 * @typedef {{exerciseSlug?: string, id: string}} PlanScene
 * @typedef {{languages: string[], scenes: PlanScene[]}} RunPlan
 * @typedef {{thumbnails: string[], videos: string[]}} SceneRequest
 * @typedef {"thumbnail" | "video"} MediaKind
 * @typedef {{bytes?: Buffer, oid: string, size: number}} PinnedMedia
 * @typedef {{exercise?: string, locales: Map<string, string>, thumbnail?: string, video?: string}} SourceEntry
 * @typedef {{extension: string, file: string, kind: MediaKind, oid: string, size: number, slug: string}} MediaEntry
 * @typedef {{slugs: string[], total: number}} FirstPage
 * @typedef {{askedBy: Map<string, string>, needed: Map<string, Set<MediaKind>>, scenes: Map<string, SceneRequest>, unrequested: string[]}} Needs
 * @typedef {{exercise: Map<string, unknown>, media: Map<MediaKind, PinnedMedia>}} PinnedExercise
 * @typedef {{contentType: string, file: string, size: number}} FoundMedia
 */

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));

const DEFAULT_PIN = "marketing/screenshots/library.json";
const SELECTION = "marketing/screenshots/selection.json";

const USAGE =
  "Usage: node scripts/marketing-library.mjs prepare --plan <plan.json> --source <fitme-library clone> --out <dir> [--cache <dir>] [--media-url <base>] [--requests <file>] [--pin <file>]";

/** The Library Scene: its rows are each App language's first page. */
const LIBRARY_SCENE = "library";

/** The Library tab's page: `useExerciseSearch` asks for 20 at a time. */
const FIRST_PAGE_SIZE = 20;

/** Every App language's Exercise text falls back to English, as the Library's. */
const FALLBACK_LANGUAGE = "en";

/** An Exercise's media files, as fitme-library's `src/media.ts` names them. */
const MEDIA_FILES = {
  thumbnail: {
    contentType: "image/jpeg",
    extension: "jpg",
    name: "thumbnail.jpg",
  },
  video: { contentType: "video/mp4", extension: "mp4", name: "video.mp4" },
};

/** @type {MediaKind[]} */
const MEDIA_KINDS = ["thumbnail", "video"];

const REVISION = /^[0-9a-f]{40}$/u;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const POINTER_PREFIX = "version https://git-lfs.github.com/spec/v1\n";

const POINTER =
  /^version https:\/\/git-lfs\.github\.com\/spec\/v1\n(?:ext-\d+-\w+ sha256:[0-9a-f]{64}\n)*oid sha256:(?<oid>[0-9a-f]{64})\nsize (?<size>\d+)\n$/u;

const MAX_POINTER_SIZE = 1024;

const SOURCE_PATH =
  /^exercises\/(?<slug>[^/]+)\/(?:(?<file>exercise\.json|thumbnail\.jpg|video\.mp4)|locales\/(?<language>[^/]+)\.json)$/u;

const TRAILING_SLASHES = /\/+$/u;
const RANGE = /^bytes=(?<start>\d*)-(?<end>\d*)$/u;

/** The URL paths the in-memory Library gives a media file on `<origin>/storage/v1`. */
const MEDIA_PATH =
  /^\/storage\/v1\/(?:render\/image|object)\/public\/library\/(?<slug>[a-z0-9-]+)\/(?<oid>[0-9a-f]{64})\.(?<extension>jpg|mp4)$/u;

/** @param {string} oid A sha256 or a commit id. */
const short = (oid) => oid.slice(0, 12);

/** @param {Buffer} bytes Content. */
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

// JSON values are read through these, so the rest of the file works with
// text, fields and lists rather than whatever a file held.
/**
 * @param {unknown} value Parsed JSON value.
 * @returns {string | undefined} The text, when it's text.
 */
const textOf = (value) => (String(value) === value ? String(value) : undefined);

/**
 * @param {unknown} value Parsed JSON value.
 * @returns {Map<string, unknown> | null} An object's fields, in their order.
 */
const fieldsOf = (value) =>
  value instanceof Object && !Array.isArray(value)
    ? new Map(Object.entries(value))
    : null;

/**
 * @param {unknown} value Parsed JSON value.
 * @returns {unknown[] | null} A list's items.
 */
const itemsOf = (value) => {
  if (!Array.isArray(value)) {
    return null;
  }

  /** @type {unknown[]} */
  const items = [];

  for (const index of value.keys()) {
    items.push(value[index]);
  }

  return items;
};

/**
 * @param {unknown} value Parsed JSON value.
 * @returns {string[] | null} A list of text, or null for anything else.
 */
const textsOf = (value) => {
  const items = itemsOf(value);
  const texts = items?.flatMap((item) => textOf(item) ?? []);

  return texts?.length === items?.length ? (texts ?? null) : null;
};

/**
 * @param {Buffer | string | undefined} raw JSON text.
 * @returns {unknown} The value, or undefined when it isn't JSON.
 */
const parseJson = (raw) => {
  /** @type {unknown} */
  let value;

  try {
    value = JSON.parse(String(raw));
  } catch {
    value = undefined;
  }

  return value;
};

/**
 * @param {string} file File to read.
 * @param {string} label The name problems give it.
 * @param {string[]} problems Collects what's wrong.
 * @returns {unknown} The parsed JSON, or undefined with a problem.
 */
const readJson = (file, label, problems) => {
  if (!fs.existsSync(file)) {
    problems.push(`${label}: can't read it`);

    return;
  }

  const value = parseJson(fs.readFileSync(file, "utf-8"));

  if (value === undefined) {
    problems.push(`${label}: not JSON`);
  }

  return value;
};

/**
 * The pinned fitme-library revision: a full commit id, changed deliberately.
 * @param {string} file The pin file.
 * @param {string} label Its name in problems.
 * @param {string[]} problems Collects what's wrong.
 * @returns {Pin | undefined} The pin.
 */
const readPin = (file, label, problems) => {
  const value = readJson(file, label, problems);
  const fields = fieldsOf(value);
  const repository = textOf(fields?.get("repository"));
  const revision = textOf(fields?.get("revision"));

  if (value === undefined) {
    return;
  }

  if (
    repository === undefined ||
    revision === undefined ||
    fields?.size !== 2
  ) {
    problems.push(
      `${label}: expected { "repository": "<owner>/<name>", "revision": "<40-character commit id>" }`
    );

    return;
  }

  if (!REVISION.test(revision)) {
    problems.push(
      `${label}: revision must be a full 40-character lowercase commit id`
    );

    return;
  }

  return { repository, revision };
};

/**
 * @param {unknown} value A plan's Scene.
 * @returns {PlanScene | undefined} The Scene, when it's one.
 */
const planSceneOf = (value) => {
  const fields = fieldsOf(value);
  const id = textOf(fields?.get("id"));
  const slug = fields?.get("exerciseSlug");
  const exerciseSlug = textOf(slug);

  if (id === undefined || (slug !== undefined && exerciseSlug === undefined)) {
    return;
  }

  return exerciseSlug === undefined ? { id } : { exerciseSlug, id };
};

/**
 * The run plan's Scenes and App languages, from `marketing-screenshots.mjs plan`.
 * @param {string} file The plan file.
 * @param {string[]} problems Collects what's wrong.
 * @returns {RunPlan | undefined} The plan.
 */
const readPlan = (file, problems) => {
  const value = readJson(file, "--plan", problems);
  const fields = fieldsOf(value);
  const scenes = itemsOf(fields?.get("scenes")) ?? [];
  const languages = itemsOf(fields?.get("languages")) ?? [];
  const planScenes = scenes.flatMap((scene) => planSceneOf(scene) ?? []);

  const planLanguages = languages.flatMap(
    (language) => textOf(fieldsOf(language)?.get("appLanguage")) ?? []
  );

  if (value === undefined) {
    return;
  }

  if (
    planScenes.length === 0 ||
    planLanguages.length === 0 ||
    planScenes.length !== scenes.length ||
    planLanguages.length !== languages.length
  ) {
    problems.push(
      "--plan: not a run plan (node scripts/marketing-screenshots.mjs plan)"
    );

    return;
  }

  return { languages: planLanguages, scenes: planScenes };
};

/**
 * @param {string[]} problems Collects what's wrong.
 * @returns {Set<string>} The selection's Scene ids.
 */
const selectionScenes = (problems) => {
  const selection = readJson(
    path.join(REPO_ROOT, SELECTION),
    SELECTION,
    problems
  );

  const scenes = itemsOf(fieldsOf(selection)?.get("scenes")) ?? [];

  return new Set(
    scenes.flatMap((scene) => textOf(fieldsOf(scene)?.get("id")) ?? [])
  );
};

/**
 * One Scene's request.
 * @param {unknown} value The request.
 * @param {string} where Its name in problems.
 * @param {string[]} problems Collects what's wrong.
 * @returns {SceneRequest | undefined} The request.
 */
const readRequest = (value, where, problems) => {
  const fields = fieldsOf(value);
  const thumbnails = textsOf(fields?.get("thumbnails") ?? []);
  const videos = textsOf(fields?.get("videos") ?? []);

  const known = [...(fields?.keys() ?? [])].every((key) =>
    ["thumbnails", "videos"].includes(key)
  );

  if (fields === null || !known || thumbnails === null || videos === null) {
    problems.push(
      `${where}: expected { "thumbnails": [Exercise slugs], "videos": [Exercise slugs] }`
    );

    return;
  }

  for (const slug of [...thumbnails, ...videos]) {
    if (!SLUG.test(slug)) {
      problems.push(`${where}: "${slug}" isn't an Exercise slug`);
    }
  }

  return { thumbnails, videos };
};

/**
 * Every Scene's requests, by Scene id; each must be a Scene of the selection,
 * whether or not this run plans it.
 * @param {string | undefined} file The requests file.
 * @param {string[]} problems Collects what's wrong.
 * @returns {Map<string, SceneRequest>} By Scene id.
 */
const readRequests = (file, problems) => {
  /** @type {Map<string, SceneRequest>} */
  const requests = new Map();

  if (file === undefined) {
    return requests;
  }

  const value = readJson(file, "--requests", problems);
  const fields = fieldsOf(value);

  if (value !== undefined && fields === null) {
    problems.push("--requests: not an object of Scene requests");
  }

  const known = selectionScenes(problems);

  for (const [scene, request] of fields ?? []) {
    const where = `--requests: ${scene}`;

    const read = known.has(scene)
      ? readRequest(request, where, problems)
      : undefined;

    if (!known.has(scene)) {
      problems.push(`${where}: not a Scene of ${SELECTION}`);
    }

    if (read !== undefined) {
      requests.set(scene, read);
    }
  }

  return requests;
};

/**
 * Runs git in the source, its output only: git's own messages can carry a
 * remote's URL, so they're never relayed.
 * @param {string} source The clone.
 * @param {string[]} args git arguments.
 * @param {string} [input] Standard input.
 */
const git = (source, args, input) => {
  const result = spawnSync("git", ["-C", source, ...args], {
    input,
    maxBuffer: 1024 * 1024 * 1024,
    stdio: ["pipe", "pipe", "ignore"],
  });

  // No git, a cut-off output or a kill all read as a failure with no output.
  return result.status === 0 && result.stdout !== null
    ? { ok: true, stdout: result.stdout }
    : { ok: false, stdout: Buffer.alloc(0) };
};

/**
 * Files an entry of `git ls-tree -z` under its Exercise.
 * @param {Map<string, SourceEntry>} entries By slug.
 * @param {string} line One entry: `<mode> <type> <blob>\t<path>`.
 */
const addTreeEntry = (entries, line) => {
  const tab = line.indexOf("\t");
  const [, type, blob] = line.slice(0, tab).split(" ");
  const groups = SOURCE_PATH.exec(line.slice(tab + 1))?.groups;

  if (type !== "blob" || blob === undefined || groups === undefined) {
    return;
  }

  const { file, language, slug } = groups;
  const entry = entries.get(slug) ?? { locales: new Map() };
  entries.set(slug, entry);

  if (language !== undefined) {
    entry.locales.set(language, blob);
  } else if (file === "exercise.json") {
    entry.exercise = blob;
  } else if (file === MEDIA_FILES.thumbnail.name) {
    entry.thumbnail = blob;
  } else {
    entry.video = blob;
  }
};

/**
 * The pinned revision's `exercises/`: every file's blob id, by slug.
 * @param {string} source The clone.
 * @param {string} revision The pinned commit.
 * @param {string[]} problems Collects what's wrong.
 * @returns {Map<string, SourceEntry> | undefined} By slug.
 */
const readTree = (source, revision, problems) => {
  if (!git(source, ["cat-file", "-e", `${revision}^{commit}`]).ok) {
    problems.push(
      `--source: revision ${short(revision)} isn't in the clone; fetch it (git fetch origin ${revision})`
    );

    return;
  }

  const tree = git(source, [
    "ls-tree",
    "-r",
    "-z",
    "--full-tree",
    revision,
    "--",
    "exercises",
  ]);

  /** @type {Map<string, SourceEntry>} */
  const entries = new Map();

  for (const line of tree.stdout.toString("utf-8").split("\0")) {
    addTreeEntry(entries, line);
  }

  if (!tree.ok || entries.size === 0) {
    problems.push(`--source: revision ${short(revision)} has no Exercises`);

    return;
  }

  return entries;
};

/**
 * Reads blobs from the clone in one `git cat-file --batch`.
 * @param {string} source The clone.
 * @param {Iterable<string>} blobs Blob ids.
 * @returns {Map<string, Buffer>} Content by blob id; a missing one is absent.
 */
const readBlobs = (source, blobs) => {
  const ids = [...new Set(blobs)];
  /** @type {Map<string, Buffer>} */
  const contents = new Map();

  if (ids.length === 0) {
    return contents;
  }

  const output = git(
    source,
    ["cat-file", "--batch"],
    `${ids.join("\n")}\n`
  ).stdout;

  let offset = 0;

  while (offset < output.length) {
    const end = output.indexOf(10, offset);

    if (end === -1) {
      break;
    }

    const [id, type, size] = output.subarray(offset, end).toString().split(" ");
    offset = end + 1;

    if (type !== "missing" && size !== undefined) {
      contents.set(id, output.subarray(offset, offset + Number(size)));
      offset += Number(size) + 1;
    }
  }

  return contents;
};

/**
 * @param {Map<string, unknown> | null | undefined} fields A locale file's fields.
 * @returns {string | undefined} Its Exercise name, trimmed as the bundle
 * schema reads it (and so as the Library sorts it); none when blank.
 */
const nameOf = (fields) => textOf(fields?.get("name"))?.trim() || undefined;

/**
 * @param {Buffer | undefined} bytes A locale file.
 * @returns {string | undefined} Its Exercise name.
 */
const nameIn = (bytes) =>
  bytes === undefined ? undefined : nameOf(fieldsOf(parseJson(bytes)));

/**
 * One App language's first page and total, from the whole index at the
 * revision: names in the language (English where it has no translation, as
 * the Library serves them), sorted as the in-memory Library sorts them
 * (`packages/library-bundle/src/in-memory-library.ts`: the language's
 * collation, then the slug). A first-page Exercise with no translation is
 * refused rather than shown in English.
 * @param {{blobs: Map<string, Buffer>, entries: Map<string, SourceEntry>, language: string}} index The index.
 * @param {string[]} problems Collects what's wrong.
 * @returns {FirstPage} The first page.
 */
const firstPage = ({ blobs, entries, language }, problems) => {
  /** @type {{name: string, slug: string, translated: boolean}[]} */
  const rows = [];

  for (const [slug, entry] of entries) {
    const translated = entry.locales.has(language);

    // The Library serves a translation wholesale, so a translation without a
    // readable name is refused rather than ranked by its English name.
    const name = nameIn(
      blobs.get(
        entry.locales.get(translated ? language : FALLBACK_LANGUAGE) ?? ""
      )
    );

    if (name === undefined) {
      problems.push(
        `${slug}: no readable ${translated ? language : FALLBACK_LANGUAGE} name`
      );
    } else {
      rows.push({ name, slug, translated });
    }
  }

  const collator = new Intl.Collator(language);

  const page = rows
    .toSorted(
      (a, b) =>
        collator.compare(a.name, b.name) || collator.compare(a.slug, b.slug)
    )
    .slice(0, FIRST_PAGE_SIZE);

  for (const row of page) {
    if (!row.translated) {
      problems.push(
        `${row.slug}: no ${language} translation (${language}'s first Library page)`
      );
    }
  }

  return { slugs: page.map((row) => row.slug), total: rows.length };
};

/**
 * A media file as the revision has it: its LFS pointer's oid and size, or,
 * committed without LFS, its own content.
 * @param {Buffer} bytes The blob.
 * @returns {PinnedMedia | undefined} The media, or undefined when malformed.
 */
const pinnedMedia = (bytes) => {
  if (
    bytes.length < MAX_POINTER_SIZE &&
    bytes.subarray(0, POINTER_PREFIX.length).toString("utf-8") ===
      POINTER_PREFIX
  ) {
    const groups = POINTER.exec(bytes.toString("utf-8"))?.groups;

    return groups === undefined
      ? undefined
      : { oid: groups.oid, size: Number(groups.size) };
  }

  return { bytes, oid: sha256(bytes), size: bytes.length };
};

/**
 * @param {Buffer} bytes Candidate content.
 * @param {PinnedMedia} media What the revision pins.
 */
const matches = (bytes, media) =>
  bytes.length === media.size && sha256(bytes) === media.oid;

/**
 * Writes verified content into the cache, atomically.
 * @param {string} cache The cache directory.
 * @param {string} oid The content's oid.
 * @param {Buffer} bytes The content.
 */
const cacheWrite = (cache, oid, bytes) => {
  const file = path.join(cache, oid);
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, bytes);
  fs.renameSync(temp, file);

  return file;
};

const DELTA_SECONDS = /^\d+$/u;
const MAX_THROTTLE_WAIT_MS = 120_000;

/** @param {string | null} value Retry-After, in seconds or as an HTTP date. */
const retryAfterMs = (value) => {
  if (!value) {
    return 0;
  }

  if (DELTA_SECONDS.test(value)) {
    return Number(value) * 1000;
  }

  const date = Date.parse(value);

  return Number.isNaN(date) ? 0 : date - Date.now();
};

/**
 * One download at a time, so backing off here pauses the entire bucket.
 * Never shorten a server's requested wait to fit the retry budget.
 * @param {string} url The pinned media URL.
 */
const fetchFromBucket = async (url) => {
  let remaining = MAX_THROTTLE_WAIT_MS;

  for (let backoff = 1000; ; backoff *= 2) {
    // oxlint-disable-next-line no-await-in-loop -- Retry only the throttled request.
    const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });

    if (response.status !== 429) {
      return response;
    }

    // oxlint-disable-next-line no-await-in-loop -- Release the connection before waiting.
    await response.body?.cancel();

    const wait = Math.max(
      backoff,
      retryAfterMs(response.headers.get("retry-after"))
    );

    if (wait > remaining) {
      return;
    }

    remaining -= wait;
    // oxlint-disable-next-line no-await-in-loop -- Respect the bucket's cooldown.
    await delay(wait);
  }
};

/**
 * Fetches one media file from the public bucket.
 * @param {string} base The bucket's URL.
 * @param {string} slug The Exercise.
 * @param {MediaKind} kind Which file.
 * @param {string} oid Its oid.
 * @returns {Promise<{bytes: Buffer} | {problem: string, rateLimited?: boolean}>} The bytes, or why not.
 */
const download = async (base, slug, kind, oid) => {
  const url = `${base.replace(TRAILING_SLASHES, "")}/${slug}/${oid}.${MEDIA_FILES[kind].extension}`;

  try {
    const response = await fetchFromBucket(url);

    if (!response) {
      return {
        problem: "media bucket rate limited (HTTP 429)",
        rateLimited: true,
      };
    }

    if (!response.ok) {
      await response.body?.cancel();

      return { problem: `not at the media URL (HTTP ${response.status})` };
    }

    return { bytes: Buffer.from(await response.arrayBuffer()) };
  } catch (error) {
    const cause = error instanceof Error ? error.cause : undefined;
    const code = textOf(fieldsOf(cause)?.get("code")) ?? "network error";

    return { problem: `couldn't download it (${code})` };
  }
};

/**
 * The source's checked-out LFS content of a media file, when it's the pinned
 * one (a pointer, or other content, isn't).
 * @param {string} file The working tree file.
 * @param {PinnedMedia} media What the revision pins.
 * @returns {Buffer | undefined} The content.
 */
const checkedOut = (file, media) => {
  if (!fs.existsSync(file) || fs.statSync(file).size !== media.size) {
    return;
  }

  const bytes = fs.readFileSync(file);

  return matches(bytes, media) ? bytes : undefined;
};

/**
 * One verified media file in the cache: the cache's copy when it still
 * matches (a corrupt one is dropped), else the revision's own content, the
 * source's checked-out LFS content, or a download, each used only when its
 * sha256 and size are the pinned ones.
 * @param {{cache: string, kind: MediaKind, media: PinnedMedia, mediaUrl: string | undefined, slug: string, source: string}} options What to get.
 * @returns {Promise<{file: string, from: "cache" | "download" | "source"} | {problem: string, rateLimited?: boolean}>} The cached file, or why not.
 */
const verifiedMedia = async ({
  cache,
  kind,
  media,
  mediaUrl,
  slug,
  source,
}) => {
  const cached = path.join(cache, media.oid);

  if (fs.existsSync(cached)) {
    if (matches(fs.readFileSync(cached), media)) {
      return { file: cached, from: "cache" };
    }

    fs.rmSync(cached, { force: true });
  }

  const local =
    media.bytes ??
    checkedOut(
      path.join(source, "exercises", slug, MEDIA_FILES[kind].name),
      media
    );

  if (local !== undefined) {
    return { file: cacheWrite(cache, media.oid, local), from: "source" };
  }

  if (mediaUrl === undefined) {
    return { problem: "not cached and no --media-url to download it from" };
  }

  const downloaded = await download(mediaUrl, slug, kind, media.oid);

  if ("problem" in downloaded) {
    return downloaded;
  }

  if (!matches(downloaded.bytes, media)) {
    return {
      problem: `the downloaded bytes don't match the pinned digest (${downloaded.bytes.length} bytes, expected ${media.size})`,
    };
  }

  return {
    file: cacheWrite(cache, media.oid, downloaded.bytes),
    from: "download",
  };
};

/**
 * The real path of a directory, or of its nearest existing parent joined
 * with the rest, so a symlinked temp directory compares as itself.
 * @param {string} dir A directory, which may not exist yet.
 * @returns {string} Its real path.
 */
const realOrSelf = (dir) => {
  if (fs.existsSync(dir)) {
    return fs.realpathSync(dir);
  }

  const parent = path.dirname(dir);

  return parent === dir
    ? dir
    : path.join(realOrSelf(parent), path.basename(dir));
};

/**
 * @param {string} parent A directory.
 * @param {string} child Another.
 * @returns {boolean} Whether `child` is `parent` or inside it.
 */
const within = (parent, child) => {
  const relative = path.relative(parent, child);

  return (
    relative === "" ||
    !(
      relative === ".." ||
      relative.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relative)
    )
  );
};

/**
 * @param {string} dir A directory, its links resolved.
 * @returns {boolean} Whether it's this repository or inside it.
 */
const insideRepository = (dir) => within(fs.realpathSync(REPO_ROOT), dir);

/** The default cache: the user's, outside every checkout. */
const defaultCache = () =>
  path.join(
    process.env.XDG_CACHE_HOME ?? path.join(os.homedir(), ".cache"),
    "fitme",
    "marketing-library"
  );

/**
 * The Exercises a Scene shows, beyond the Library's pages.
 * @param {PlanScene} scene A planned Scene.
 * @param {Map<string, SceneRequest>} requests The requests.
 * @returns {SceneRequest} Its thumbnails and videos.
 */
const sceneMedia = (scene, requests) => {
  const request = requests.get(scene.id) ?? { thumbnails: [], videos: [] };
  const own = scene.exerciseSlug === undefined ? [] : [scene.exerciseSlug];

  return {
    thumbnails: [...new Set([...own, ...request.thumbnails])],
    videos: [...new Set([...own, ...request.videos])],
  };
};

/**
 * Which media of which Exercise the plan needs, and who asked first.
 * @param {RunPlan} plan The plan.
 * @param {Map<string, SceneRequest>} requests The requests.
 * @param {Map<string, FirstPage>} pages Each language's first page.
 * @returns {Needs} The needs.
 */
const collectNeeds = (plan, requests, pages) => {
  /** @type {Needs} */
  const needs = {
    askedBy: new Map(),
    needed: new Map(),
    scenes: new Map(),
    unrequested: [],
  };

  /**
   * @param {string} slug The Exercise.
   * @param {MediaKind} kind Which media.
   * @param {string} by Who asks.
   */
  const need = (slug, kind, by) => {
    needs.needed.set(slug, (needs.needed.get(slug) ?? new Set()).add(kind));

    if (!needs.askedBy.has(slug)) {
      needs.askedBy.set(slug, by);
    }
  };

  for (const scene of plan.scenes) {
    const media = sceneMedia(scene, requests);
    needs.scenes.set(scene.id, media);

    // Every Scene but the Library shows Exercises: one with none would go to
    // capture with no thumbnails.
    if (scene.id !== LIBRARY_SCENE && media.thumbnails.length === 0) {
      needs.unrequested.push(scene.id);
    }

    for (const kind of MEDIA_KINDS) {
      for (const slug of kind === "video" ? media.videos : media.thumbnails) {
        need(slug, kind, scene.id);
      }
    }
  }

  for (const [language, page] of pages) {
    for (const slug of page.slugs) {
      need(slug, "thumbnail", `${language}'s first Library page`);
    }
  }

  return needs;
};

/**
 * Refuses a Scene with no Exercises requested, a needed Exercise the
 * revision hasn't got, and one missing English (the bundle requires it) or a
 * planned App language's translation.
 * @param {{entries: Map<string, SourceEntry>, languages: string[], needs: Needs, revision: string}} options What to check.
 * @param {string[]} problems Collects what's wrong.
 */
const checkNeeds = ({ entries, languages, needs, revision }, problems) => {
  for (const scene of needs.unrequested) {
    problems.push(
      `${scene}: no Exercises requested; name its thumbnails in --requests`
    );
  }

  for (const [slug, by] of needs.askedBy) {
    const entry = entries.get(slug);

    if (entry === undefined) {
      problems.push(
        `${slug}: no such Exercise at revision ${short(revision)} (${by})`
      );
    }

    for (const language of entry === undefined ? [] : languages) {
      if (!entry?.locales.has(language)) {
        problems.push(`${slug}: no ${language} translation (${by})`);
      }
    }
  }
};

/**
 * Each included Exercise's exercise.json and pinned media.
 * @param {{entries: Map<string, SourceEntry>, included: string[], source: string}} options What to read.
 * @param {string[]} problems Collects what's wrong.
 * @returns {Map<string, PinnedExercise>} By slug.
 */
const readPinned = ({ entries, included, source }, problems) => {
  const blobs = readBlobs(
    source,
    included.flatMap((slug) => {
      const entry = entries.get(slug);

      return [entry?.exercise, entry?.thumbnail, entry?.video].flatMap(
        (blob) => blob ?? []
      );
    })
  );

  /** @type {Map<string, PinnedExercise>} */
  const pinned = new Map();

  for (const slug of included) {
    const entry = entries.get(slug);
    const exercise = fieldsOf(parseJson(blobs.get(entry?.exercise ?? "")));
    /** @type {Map<MediaKind, PinnedMedia>} */
    const media = new Map();

    if (entry === undefined || exercise === null) {
      problems.push(`${slug}: no readable exercise.json`);
      continue;
    }

    for (const kind of MEDIA_KINDS) {
      const blob = blobs.get(entry[kind] ?? "");
      const read = blob === undefined ? undefined : pinnedMedia(blob);
      const { name } = MEDIA_FILES[kind];

      if (blob === undefined) {
        problems.push(`${slug}: no ${name}`);
      } else if (read === undefined) {
        problems.push(`${slug}: ${name} is a malformed Git LFS pointer`);
      } else {
        media.set(kind, read);
      }
    }

    pinned.set(slug, { exercise, media });
  }

  return pinned;
};

/**
 * Verifies every needed media file into the cache, each oid once.
 * @param {{cache: string, mediaUrl: string | undefined, needs: Needs, pinned: Map<string, PinnedExercise>, source: string}} options What to fetch.
 * @param {string[]} problems Collects what's wrong.
 * @returns {Promise<{counts: Record<"cache" | "download" | "source", number>, media: MediaEntry[], verified: Map<string, string>}>} The media.
 */
const fetchMedia = async (
  { cache, mediaUrl, needs, pinned, source },
  problems
) => {
  /** @type {MediaEntry[]} */
  const media = [];
  /** @type {Map<string, {kind: MediaKind, media: PinnedMedia, slug: string}>} The first need of each oid. */
  const byOid = new Map();

  for (const [slug, { media: files }] of pinned) {
    for (const [kind, file] of files) {
      if (needs.needed.get(slug)?.has(kind)) {
        const { extension } = MEDIA_FILES[kind];
        media.push({
          extension,
          file: `media/${slug}/${file.oid}.${extension}`,
          kind,
          oid: file.oid,
          size: file.size,
          slug,
        });

        const first = byOid.get(file.oid);

        if (first === undefined) {
          byOid.set(file.oid, { kind, media: file, slug });
        } else if (first.media.size !== file.size) {
          problems.push(
            `${slug}: ${kind} sha256:${short(file.oid)}: pinned at ${file.size} bytes, but at ${first.media.size} for ${first.slug}`
          );
        }
      }
    }
  }

  const counts = { cache: 0, download: 0, source: 0 };
  /** @type {Map<string, string>} */
  const verified = new Map();

  if (problems.length > 0) {
    return { counts, media, verified };
  }

  fs.mkdirSync(cache, { recursive: true });

  for (const want of byOid.values()) {
    // oxlint-disable-next-line no-await-in-loop -- Keep one bucket request in flight across all locales.
    const got = await verifiedMedia({ cache, mediaUrl, source, ...want });

    if ("problem" in got) {
      problems.push(
        `${want.slug}: ${want.kind} sha256:${short(want.media.oid)}: ${got.problem}`
      );

      if (got.rateLimited) {
        break;
      }
    } else {
      verified.set(want.media.oid, got.file);
      counts[got.from] += 1;
    }
  }

  return { counts, media, verified };
};

/**
 * Each included Exercise's English and planned App languages' text, every
 * one an object with a name: one that isn't is refused rather than left out
 * of the bundle, where the Library would serve English in its place.
 * @param {{entries: Map<string, SourceEntry>, included: string[], languages: string[], needs: Needs, source: string}} options What to read.
 * @param {string[]} problems Collects what's wrong.
 * @returns {Map<string, [string, Map<string, unknown>][]>} By slug: App language and text.
 */
const readLocales = (
  { entries, included, languages, needs, source },
  problems
) => {
  /**
   * @param {string} slug An Exercise.
   * @returns {[string, string][]} Its kept locale files: App language and blob.
   */
  const localesOf = (slug) =>
    [...(entries.get(slug)?.locales ?? [])].filter(([language]) =>
      languages.includes(language)
    );

  const blobs = readBlobs(
    source,
    included.flatMap((slug) => localesOf(slug).map(([, blob]) => blob))
  );

  /** @type {Map<string, [string, Map<string, unknown>][]>} */
  const locales = new Map();

  for (const slug of included) {
    /** @type {[string, Map<string, unknown>][]} */
    const kept = [];

    for (const [language, blob] of localesOf(slug)) {
      const fields = fieldsOf(parseJson(blobs.get(blob)));

      if (nameOf(fields) === undefined) {
        problems.push(
          `${slug}: unreadable ${language} translation (${needs.askedBy.get(slug) ?? "requested"})`
        );
      } else {
        kept.push([language, fields]);
      }
    }

    locales.set(slug, kept);
  }

  return locales;
};

/**
 * The bundle's version 2 shape, pruned: the included Exercises in slug order
 * (as fitme-library builds it), each with English and the planned App
 * languages' text it has.
 * @param {{locales: Map<string, [string, Map<string, unknown>][]>, pinned: Map<string, PinnedExercise>}} options What to build.
 */
const buildBundle = ({ locales, pinned }) => ({
  exercises: [...pinned].map(([slug, { exercise, media }]) => ({
    slug,
    ...Object.fromEntries(exercise),
    locales: Object.fromEntries(
      (locales.get(slug) ?? []).map(([language, fields]) => [
        language,
        Object.fromEntries(fields),
      ])
    ),
    thumbnail: {
      extension: MEDIA_FILES.thumbnail.extension,
      oid: media.get("thumbnail")?.oid,
    },
    video: {
      extension: MEDIA_FILES.video.extension,
      oid: media.get("video")?.oid,
    },
  })),
  version: 2,
});

/**
 * Replaces the snapshot directory's contents: the bundle, the manifest and
 * the media, linked from the cache (copied where a link can't be made).
 * @param {{bundle: unknown, manifest: {media: MediaEntry[]}, out: string, verified: Map<string, string>}} snapshot What to write.
 */
const writeSnapshot = ({ bundle, manifest, out, verified }) => {
  fs.rmSync(out, { force: true, recursive: true });
  fs.mkdirSync(out, { recursive: true });

  for (const entry of manifest.media) {
    const target = path.join(out, entry.file);
    const cached = verified.get(entry.oid) ?? "";
    fs.mkdirSync(path.dirname(target), { recursive: true });

    try {
      fs.linkSync(cached, target);
    } catch {
      fs.copyFileSync(cached, target);
    }
  }

  fs.writeFileSync(
    path.join(out, "bundle.json"),
    `${JSON.stringify(bundle)}\n`
  );
  fs.writeFileSync(
    path.join(out, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`
  );
};

/**
 * Prepares the snapshot: reads the revision, works out the first pages from
 * the whole index, prunes, verifies and caches the media and writes `out`.
 * Nothing is downloaded or written while any Exercise, translation or
 * pointer is missing.
 * @param {{cache: string, mediaUrl: string | undefined, out: string, pin: Pin, plan: RunPlan, requests: Map<string, SceneRequest>, source: string}} options The inputs.
 * @returns {Promise<{problems: string[], summary?: string}>} What happened.
 */
const prepare = async ({
  cache,
  mediaUrl,
  out,
  pin,
  plan,
  requests,
  source,
}) => {
  /** @type {string[]} */
  const problems = [];
  const entries = readTree(source, pin.revision, problems);

  if (entries === undefined) {
    return { problems };
  }

  const languages = [...new Set([FALLBACK_LANGUAGE, ...plan.languages])];

  const names = readBlobs(
    source,
    [...entries.values()].flatMap((entry) =>
      languages.flatMap((language) => entry.locales.get(language) ?? [])
    )
  );

  const pages = new Map(
    plan.scenes.some((scene) => scene.id === LIBRARY_SCENE)
      ? plan.languages.map((language) => [
          language,
          firstPage({ blobs: names, entries, language }, problems),
        ])
      : []
  );

  const needs = collectNeeds(plan, requests, pages);
  checkNeeds({ entries, languages, needs, revision: pin.revision }, problems);

  const included = [...needs.needed.keys()]
    .filter((slug) => entries.has(slug))
    .toSorted();

  const pinned = readPinned({ entries, included, source }, problems);

  const locales = readLocales(
    { entries, included, languages, needs, source },
    problems
  );

  if (problems.length > 0) {
    return { problems };
  }

  const fetched = await fetchMedia(
    { cache, mediaUrl, needs, pinned, source },
    problems
  );

  if (problems.length > 0) {
    return { problems };
  }

  writeSnapshot({
    bundle: buildBundle({ locales, pinned }),
    manifest: {
      firstPages: Object.fromEntries(pages),
      languages: plan.languages,
      media: fetched.media,
      repository: pin.repository,
      revision: pin.revision,
      scenes: Object.fromEntries(needs.scenes),
    },
    out,
    verified: fetched.verified,
  });

  const { counts } = fetched;

  return {
    problems,
    summary: `Prepared ${included.length} Exercises and ${fetched.media.length} media files at ${pin.repository}@${short(pin.revision)} in ${out}: ${counts.download} downloaded, ${counts.cache} from the cache, ${counts.source} from the source`,
  };
};

/**
 * A snapshot to serve: its bundle (for the in-memory Library, with the
 * fixture server's origin as `supabaseUrl`), its manifest, and `lookup`,
 * which answers a media request's URL path (the render endpoint's thumbnail,
 * whatever `width` and `height` the app asks for, served as the pinned file
 * for the app to scale, or the object's own path) with the snapshot's file,
 * or null for anything the snapshot hasn't got.
 * @param {string} dir The snapshot directory.
 */
export const loadSnapshot = (dir) => {
  /** @type {unknown} */
  const manifest = parseJson(
    fs.readFileSync(path.join(dir, "manifest.json"), "utf-8")
  );

  /** @type {unknown} */
  const bundle = parseJson(
    fs.readFileSync(path.join(dir, "bundle.json"), "utf-8")
  );

  /** @type {Map<string, FoundMedia>} */
  const media = new Map();

  for (const item of itemsOf(fieldsOf(manifest)?.get("media")) ?? []) {
    const entry = fieldsOf(item);
    const kind = textOf(entry?.get("kind")) === "video" ? "video" : "thumbnail";
    const file = textOf(entry?.get("file")) ?? "";

    media.set(file.replace("media/", ""), {
      contentType: MEDIA_FILES[kind].contentType,
      file: path.join(dir, file),
      size: Number(entry?.get("size")),
    });
  }

  return {
    bundle,
    manifest,
    /**
     * @param {string} pathname A request's URL path.
     * @returns {FoundMedia | null} The file.
     */
    lookup: (pathname) => {
      const groups = MEDIA_PATH.exec(pathname)?.groups;

      return groups === undefined
        ? null
        : (media.get(`${groups.slug}/${groups.oid}.${groups.extension}`) ??
            null);
    },
  };
};

/**
 * The byte range a `Range` header asks for, or null when it's unsatisfiable.
 * @param {string | undefined} header The header.
 * @param {number} size The file's size.
 * @returns {{end: number, partial: boolean, start: number} | null} The range.
 */
const rangeOf = (header, size) => {
  if (header === undefined) {
    return { end: size - 1, partial: false, start: 0 };
  }

  const groups = RANGE.exec(header)?.groups;

  if (groups === undefined || (groups.start === "" && groups.end === "")) {
    return null;
  }

  const start =
    groups.start === ""
      ? Math.max(0, size - Number(groups.end))
      : Number(groups.start);

  const end =
    groups.start === "" || groups.end === ""
      ? size - 1
      : Math.min(Number(groups.end), size - 1);

  return start > end || start >= size ? null : { end, partial: true, start };
};

/**
 * Answers a media request with a snapshot file, seekable: one `Range` gets a
 * 206 with that part, an unsatisfiable one a 416, and HEAD the headers only.
 * @param {import("node:http").IncomingMessage} request The request.
 * @param {import("node:http").ServerResponse} response The response.
 * @param {FoundMedia} found What `lookup` found.
 */
export const serveMedia = (request, response, found) => {
  const { contentType, file, size } = found;
  const headers = { "Accept-Ranges": "bytes", "Content-Type": contentType };
  const range = rangeOf(request.headers.range, size);

  if (range === null) {
    response
      .writeHead(416, { ...headers, "Content-Range": `bytes */${size}` })
      .end();

    return;
  }

  /** @type {Record<string, number | string>} */
  const answer = { ...headers, "Content-Length": range.end - range.start + 1 };

  if (range.partial) {
    answer["Content-Range"] = `bytes ${range.start}-${range.end}/${size}`;
  }

  response.writeHead(range.partial ? 206 : 200, answer);

  if (request.method === "HEAD") {
    response.end();
  } else {
    const stream = fs.createReadStream(file, {
      end: range.end,
      start: range.start,
    });

    // `pipe` leaves the file open when the client goes away mid-response.
    response.on("close", () => stream.destroy());
    // Let the fixture server distinguish a read error from a client
    // abandoning a range while seeking. Both emit close before finish.
    stream.on("error", (error) => response.destroy(error));
    stream.pipe(response);
  }
};

/** @param {string[]} problems What's wrong. */
const report = (problems) => {
  for (const problem of problems) {
    console.error(problem);
  }
};

/** @param {string[]} args Command arguments. */
const parseCommand = (args) => {
  try {
    return parseArgs({
      allowPositionals: true,
      args,
      options: {
        cache: { type: "string" },
        "media-url": { type: "string" },
        out: { type: "string" },
        pin: { type: "string" },
        plan: { type: "string" },
        requests: { type: "string" },
        source: { type: "string" },
      },
    });
  } catch {
    return null;
  }
};

/**
 * Refuses a snapshot or cache inside this repository, a cache inside the
 * snapshot, and an `--out` that holds something other than a snapshot.
 * @param {{cache: string, out: string}} dirs The directories, links resolved.
 * @param {string[]} problems Collects what's wrong.
 */
const checkDirectories = ({ cache, out }, problems) => {
  for (const [flag, dir] of [
    ["--out", out],
    ["--cache", cache],
  ]) {
    if (insideRepository(dir)) {
      problems.push(
        `${flag}: inside this repository; private Library files must stay outside it`
      );
    }
  }

  if (within(out, cache)) {
    problems.push(
      "--cache: inside --out, which every run replaces; keep the cache elsewhere"
    );
  }

  if (
    fs.existsSync(out) &&
    fs.readdirSync(out).length > 0 &&
    !fs.existsSync(path.join(out, "manifest.json"))
  ) {
    problems.push(
      "--out: not empty and not a snapshot; choose an empty directory"
    );
  }
};

/** @param {string[]} args Command arguments. */
const main = async (args) => {
  const parsed = parseCommand(args);
  const values = parsed?.values ?? {};
  const [command, ...rest] = parsed?.positionals ?? [];

  if (
    command !== "prepare" ||
    rest.length > 0 ||
    !values.plan ||
    !values.source ||
    !values.out
  ) {
    console.error(USAGE);

    return 2;
  }

  /** @type {string[]} */
  const problems = [];

  const pin = readPin(
    values.pin ?? path.join(REPO_ROOT, DEFAULT_PIN),
    values.pin ?? DEFAULT_PIN,
    problems
  );

  const plan = readPlan(values.plan, problems);
  const requests = readRequests(values.requests, problems);
  // Links resolved, so the snapshot replaces the directory that was checked,
  // never a link to it.
  const cache = realOrSelf(path.resolve(values.cache ?? defaultCache()));
  const out = realOrSelf(path.resolve(values.out));
  checkDirectories({ cache, out }, problems);

  if (pin === undefined || plan === undefined || problems.length > 0) {
    report(problems);

    return 1;
  }

  const result = await prepare({
    cache,
    mediaUrl: values["media-url"] || undefined,
    out,
    pin,
    plan,
    requests,
    source: path.resolve(values.source),
  });

  if (result.summary === undefined) {
    report(result.problems);

    return 1;
  }

  console.log(result.summary);

  return 0;
};

if (process.argv[1] === import.meta.filename) {
  process.exitCode = await main(process.argv.slice(2));
}
