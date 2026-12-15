import { z } from "zod";

/** A Creator, as their code shows them to the people they bring (`GLOSSARY.md`). */
export interface Creator {
  /** Their Creator code, in capitals. */
  code: string;
  name: string;
  /** Their picture, or `null` without one. */
  photoUrl: string | null;
}

/**
 * Who Creator codes belong to (WinWinKit, ADR 0032). `findCreator` takes a
 * code in capitals and answers its Creator, or `null` for a code that isn't
 * an active Creator's; it rejects with `CreatorCodesUnavailableError` when it
 * can't tell.
 */
export interface CreatorCodes {
  findCreator: (code: string) => Promise<Creator | null>;
}

/** WinWinKit couldn't say who a code belongs to: it failed, took too long, or has no key. */
export class CreatorCodesUnavailableError extends Error {
  override name = "CreatorCodesUnavailableError";
}

/** What a Creator code can be: 4 to 12 letters and digits, any case. */
export const CREATOR_CODE_PATTERN = /^[A-Za-z0-9]{4,12}$/u;

/** The one way a Creator code is spelled: in capitals. */
export const normalizeCreatorCode = (code: string) => code.toUpperCase();

/** How long a WinWinKit request may take before it counts as failed. */
export const WINWINKIT_TIMEOUT_MS = 5000;

const WINWINKIT_URL = "https://api.winwinkit.com";

/** The `fetch` the client asks WinWinKit through; the global one unless a test stubs it. */
export type WinWinKitFetch = (
  url: string,
  init: RequestInit
) => Promise<Response>;

/**
 * WinWinKit's Get Code answer, only as far as it's read: an affiliate code's
 * entity is the affiliate (the Creator), a promo or referral code's is
 * something else, which is never read.
 */
const CodeAnswer = z.object({
  data: z.object({
    code: z.string(),
    entity: z.unknown(),
    is_active: z.boolean(),
    type: z.string(),
  }),
});

const Affiliate = z.object({
  logo_url: z.string().nullable(),
  name: z.string(),
});

/**
 * The Creator codes on WinWinKit's API: Get Code (`GET /codes/{code}`) with
 * the secret key in `x-api-key`. The key goes nowhere else: no error this
 * throws carries it, or anything WinWinKit answered.
 */
export const winWinKitCreatorCodes = ({
  apiKey,
  fetch = globalThis.fetch,
  timeoutMs = WINWINKIT_TIMEOUT_MS,
}: {
  apiKey: string;
  fetch?: WinWinKitFetch;
  timeoutMs?: number;
}): CreatorCodes => ({
  findCreator: async (code) => {
    let response: Response;

    try {
      response = await fetch(
        `${WINWINKIT_URL}/codes/${encodeURIComponent(code)}`,
        {
          headers: { accept: "application/json", "x-api-key": apiKey },
          signal: AbortSignal.timeout(timeoutMs),
        }
      );
    } catch (error) {
      // Only the failure's kind: fetch's own message can quote a header
      // value, the key included (an invalid one, such as with a newline).
      const kind = error instanceof Error ? error.name : "unknown";

      throw new CreatorCodesUnavailableError(
        `WinWinKit didn't answer (${kind})`
      );
    }

    if (!response.ok) {
      // Unread, it would keep the connection out of the pool.
      await response.body?.cancel();
    }

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      throw new CreatorCodesUnavailableError(
        `WinWinKit answered ${response.status}`
      );
    }

    let body: unknown;

    try {
      body = await response.json();
    } catch {
      throw new CreatorCodesUnavailableError("WinWinKit's answer isn't JSON");
    }

    const answer = CodeAnswer.safeParse(body);

    if (!answer.success) {
      throw new CreatorCodesUnavailableError("WinWinKit's answer isn't a code");
    }

    const { data } = answer.data;

    if (data.type !== "affiliate" || !data.is_active) {
      return null;
    }

    const affiliate = Affiliate.safeParse(data.entity);

    if (!affiliate.success) {
      throw new CreatorCodesUnavailableError(
        "WinWinKit's answer isn't an affiliate"
      );
    }

    return {
      code: normalizeCreatorCode(data.code),
      name: affiliate.data.name,
      photoUrl: affiliate.data.logo_url || null,
    };
  },
});

/**
 * The Creator codes on WinWinKit with `WINWINKIT_API_KEY`; without one, every
 * lookup fails as unavailable and asks no one.
 */
export const creatorCodesFromEnv = (
  env: { WINWINKIT_API_KEY?: string | undefined },
  { fetch }: { fetch?: WinWinKitFetch } = {}
): CreatorCodes => {
  const apiKey = env.WINWINKIT_API_KEY;

  if (!apiKey) {
    return {
      findCreator: () =>
        Promise.reject(
          new CreatorCodesUnavailableError("WINWINKIT_API_KEY is not set")
        ),
    };
  }

  return winWinKitCreatorCodes({ apiKey, fetch });
};
