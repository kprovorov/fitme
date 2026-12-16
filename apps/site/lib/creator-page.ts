// A Creator's page for their followers, `/with/<code>` (FIT-1221, ADR 0032):
// who the code belongs to, read from the Public API, and what the page offers
// on the visitor's device. Plain TypeScript with no `@/` import, so the
// site's `node --test` suite imports it as is.
import { z } from "zod";

/** A Creator code as the Public API takes one: 4 to 12 letters and digits. */
const CREATOR_CODE_PATTERN = /^[A-Z0-9]{4,12}$/u;

/** How long the site keeps the Public API's answer, as the API caches it. */
const CREATOR_REVALIDATE_SECONDS = 300;

/** How long the page waits for the Public API before it shows no offer. */
const CREATOR_LOOKUP_TIMEOUT_MS = 3000;

interface Creator {
  /** The Creator code, always in capitals. */
  code: string;
  name: string;
  /** The Creator's picture, `null` without one. */
  photoUrl: string | null;
}

/**
 * A code from the page's address the way the Public API stores it: trimmed
 * and in capitals, so `/with/mike` and `/with/MIKE` are the same page. `null`
 * for anything that can't be a code, which is never sent to the API.
 */
const normalizeCreatorCode = (raw: string): string | null => {
  let decoded: string;

  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }

  const code = decoded.trim().toUpperCase();

  return CREATOR_CODE_PATTERN.test(code) ? code : null;
};

/** `GET /v1/creators/{code}`'s answer, as far as the page reads it. */
const CreatorAnswer = z.object({
  data: z.object({
    code: z.string(),
    name: z.string().trim().min(1),
    photo_url: z.string().nullable(),
  }),
});

/** The Creator in a `GET /v1/creators/{code}` answer, `null` for anything else. */
const creatorOf = (body: unknown): Creator | null => {
  const answer = CreatorAnswer.safeParse(body);

  if (!answer.success) {
    return null;
  }

  const { code, name, photo_url: photoUrl } = answer.data.data;

  // Only a web address is drawn as the picture
  return {
    code,
    name,
    photoUrl: photoUrl?.startsWith("https://") ? photoUrl : null,
  };
};

type CreatorFetch = (
  url: string,
  init: RequestInit & { next?: { revalidate?: number } }
) => Promise<Response>;

interface FindCreatorOptions {
  /** The Public API's base URL (`PUBLIC_API_URL`); unset asks no one. */
  apiUrl: string | undefined;
  fetch?: CreatorFetch;
  timeoutMs?: number;
}

/**
 * Who a code from the page's address belongs to, from the Public API's
 * `GET /v1/creators/{code}`, kept for as long as the API caches it. Never
 * throws: a code that can't be one, an unknown or switched-off code (404), a
 * failing or slow API and an answer it can't read are all `null`, and the
 * page then shows the plain download page.
 */
const findCreator = async (
  rawCode: string,
  {
    apiUrl,
    fetch = globalThis.fetch,
    timeoutMs = CREATOR_LOOKUP_TIMEOUT_MS,
  }: FindCreatorOptions
): Promise<Creator | null> => {
  const code = normalizeCreatorCode(rawCode);
  const base = apiUrl?.trim().replace(/\/+$/u, "");

  if (!code || !base) {
    return null;
  }

  try {
    const response = await fetch(
      `${base}/v1/creators/${encodeURIComponent(code)}`,
      {
        headers: { Accept: "application/json" },
        next: { revalidate: CREATOR_REVALIDATE_SECONDS },
        signal: AbortSignal.timeout(timeoutMs),
      }
    );

    if (!response.ok) {
      return null;
    }

    return creatorOf(await response.json());
  } catch {
    return null;
  }
};

/** The visitor's device, as far as the page needs to know it. */
type Device = "android" | "computer" | "iphone";

/**
 * The device a `User-Agent` names. An iPad, and an iPhone inside Instagram or
 * TikTok, is an iPhone; a desktop-mode iPad names a Mac and gets the
 * computer's page, which still has the App Store button.
 */
const deviceOf = (userAgent = ""): Device => {
  if (/android/iu.test(userAgent)) {
    return "android";
  }

  if (/iphone|ipad|ipod/iu.test(userAgent)) {
    return "iphone";
  }

  return "computer";
};

interface PageActions {
  /** The App Store button. */
  appStore: boolean;
  /** "Fitme is only on iPhone for now", in place of the App Store button. */
  iphoneOnly: boolean;
  /** A QR code opening the same page on a phone. */
  qrCode: boolean;
}

/** What the page offers to do next on a device. */
const pageActionsFor = (device: Device): PageActions => ({
  appStore: device !== "android",
  iphoneOnly: device === "android",
  qrCode: device === "computer",
});

/**
 * The page's own address for the QR code: the host it was asked on (a
 * preview deployment's included), else `fallback`.
 */
const pageUrlOf = (
  path: string,
  {
    fallback,
    host,
    proto,
  }: { fallback: string; host: string | null; proto: string | null }
) => {
  // A host that isn't one (a proxy chain, a bad port) falls back too
  const origin = host ? `${proto === "http" ? "http" : "https"}://${host}` : "";

  return URL.canParse(path, origin)
    ? new URL(path, origin).toString()
    : new URL(path, fallback).toString();
};

export {
  CREATOR_CODE_PATTERN,
  CREATOR_REVALIDATE_SECONDS,
  deviceOf,
  findCreator,
  normalizeCreatorCode,
  pageActionsFor,
  pageUrlOf,
};

export type { Creator, CreatorFetch, Device, PageActions };
