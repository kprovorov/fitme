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
 * What claiming a Creator code for a User came to. WinWinKit allows one claim
 * per User and the first one wins: `claimed` when the code is now the User's,
 * a repeat of the same code included; `held` when the User already holds
 * another one (`code` in capitals, or `null` when WinWinKit no longer says
 * which); `unknown_code` when WinWinKit has no such code to claim.
 */
export type CreatorCodeClaim =
  | { status: "claimed" }
  | { code: string | null; status: "held" }
  | { status: "unknown_code" };

/**
 * Who Creator codes belong to (WinWinKit, ADR 0032), each taking a code in
 * capitals and rejecting with `CreatorCodesUnavailableError` when it can't
 * tell. `findCreator` answers the code's Creator, or `null` for a code that
 * isn't an active Creator's (`includeSwitchedOff` answers a switched-off
 * Creator's too). `claimCode` claims it for a User, sending WinWinKit the
 * User id and the code and nothing else.
 */
export interface CreatorCodes {
  claimCode: (userId: string, code: string) => Promise<CreatorCodeClaim>;
  /**
   * The code a User has claimed, in capitals (`code` `null` when WinWinKit no
   * longer says which), or `null` before any claim.
   */
  findClaimedCode: (userId: string) => Promise<{ code: string | null } | null>;
  findCreator: (
    code: string,
    options?: { includeSwitchedOff?: boolean }
  ) => Promise<Creator | null>;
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

/**
 * WinWinKit's User, as Claim Code and Get User answer it, only as far as it's
 * read: the code the User claimed (`referred_by`), `null` before any.
 */
const UserAnswer = z.object({
  data: z.object({
    referred_by: z.object({ code: z.string().nullable() }).nullable(),
  }),
});

const ClaimAnswer = z.object({
  data: z.object({ user: UserAnswer.shape.data }),
});

/** What a User's claimed code comes to for `code`, from their `referred_by`. */
const claimOf = (
  code: string,
  referredBy: { code: string | null }
): CreatorCodeClaim => {
  const held =
    referredBy.code === null ? null : normalizeCreatorCode(referredBy.code);

  return held === code ? { status: "claimed" } : { code: held, status: "held" };
};

const Affiliate = z.object({
  logo_url: z.string().nullable(),
  name: z.string(),
});

/** A 2xx answer's JSON parsed by `schema`; anything else fails as unavailable. */
const readAnswer = async <T>(
  response: Response,
  schema: z.ZodType<T>,
  what: string
) => {
  let body: unknown;

  try {
    body = await response.json();
  } catch {
    throw new CreatorCodesUnavailableError("WinWinKit's answer isn't JSON");
  }

  const answer = schema.safeParse(body);

  if (!answer.success) {
    throw new CreatorCodesUnavailableError(`WinWinKit's answer isn't ${what}`);
  }

  return answer.data;
};

/**
 * The Creator codes on WinWinKit's API with the secret key in `x-api-key`:
 * Get Code (`GET /codes/{code}`), Claim Code (`POST /users/{id}/claim-code`)
 * and, when a claim is refused, Get User (`GET /users/{id}`). The key goes
 * nowhere else: no error this throws carries it, or anything WinWinKit
 * answered.
 */
export const winWinKitCreatorCodes = ({
  apiKey,
  fetch = globalThis.fetch,
  timeoutMs = WINWINKIT_TIMEOUT_MS,
}: {
  apiKey: string;
  fetch?: WinWinKitFetch;
  timeoutMs?: number;
}): CreatorCodes => {
  const ask = async (path: string, init: RequestInit = {}) => {
    try {
      return await fetch(`${WINWINKIT_URL}${path}`, {
        ...init,
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          "x-api-key": apiKey,
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      // Only the failure's kind: fetch's own message can quote a header
      // value, the key included (an invalid one, such as with a newline).
      const kind = error instanceof Error ? error.name : "unknown";

      throw new CreatorCodesUnavailableError(
        `WinWinKit didn't answer (${kind})`
      );
    }
  };

  /** Get User's `referred_by`: `null` before any claim, or for a User WinWinKit hasn't got. */
  const referredBy = async (userId: string) => {
    const response = await ask(`/users/${encodeURIComponent(userId)}`);

    if (response.status === 404) {
      await response.body?.cancel();

      return null;
    }

    if (!response.ok) {
      await response.body?.cancel();

      throw new CreatorCodesUnavailableError(
        `WinWinKit answered ${response.status} for the User`
      );
    }

    const user = await readAnswer(response, UserAnswer, "a User");

    return user.data.referred_by;
  };

  return {
    claimCode: async (userId, code) => {
      const response = await ask(
        `/users/${encodeURIComponent(userId)}/claim-code`,
        // The code alone: no user properties, so no email or name.
        { body: JSON.stringify({ code }), method: "POST" }
      );

      if (response.ok) {
        const answer = await readAnswer(response, ClaimAnswer, "a claim");
        const claimed = answer.data.user.referred_by;

        if (!claimed) {
          throw new CreatorCodesUnavailableError(
            "WinWinKit's claim answered no claimed code"
          );
        }

        return claimOf(code, claimed);
      }

      await response.body?.cancel();

      if (response.status === 404) {
        return { status: "unknown_code" };
      }

      if (
        response.status >= 500 ||
        response.status === 401 ||
        response.status === 429
      ) {
        throw new CreatorCodesUnavailableError(
          `WinWinKit answered ${response.status} to the claim`
        );
      }

      // Refused: WinWinKit's error codes aren't documented, so its User says
      // whether it's because they already claimed one. Otherwise the code
      // can't be claimed (switched off since, say), and trying again won't
      // change that.
      const claimed = await referredBy(userId);

      return claimed ? claimOf(code, claimed) : { status: "unknown_code" };
    },
    findClaimedCode: async (userId) => {
      const claimed = await referredBy(userId);

      if (!claimed) {
        return null;
      }

      return {
        code: claimed.code === null ? null : normalizeCreatorCode(claimed.code),
      };
    },
    findCreator: async (code, { includeSwitchedOff = false } = {}) => {
      const response = await ask(`/codes/${encodeURIComponent(code)}`);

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

      const { data } = await readAnswer(response, CodeAnswer, "a code");

      if (
        data.type !== "affiliate" ||
        !(data.is_active || includeSwitchedOff)
      ) {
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
  };
};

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
    const missing = () =>
      Promise.reject(
        new CreatorCodesUnavailableError("WINWINKIT_API_KEY is not set")
      );

    return {
      claimCode: missing,
      findClaimedCode: missing,
      findCreator: missing,
    };
  }

  return winWinKitCreatorCodes({ apiKey, fetch });
};
