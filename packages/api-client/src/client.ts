import createClient from "openapi-fetch";
import type { Client } from "openapi-fetch";

import type { paths } from "./schema";

/** Seconds to wait after a 429 whose `Retry-After` can't be read. */
const DEFAULT_RETRY_AFTER_SECONDS = 60;

/**
 * Every failed Public API call: a non-2xx answer (`status`, the API's `code`
 * and `message`), a network failure or an unset base URL (`status` and `code`
 * `null`). A 429 also carries `retryAfterSeconds`.
 */
export class ApiError extends Error {
  readonly status: number | null;
  readonly code: string | null;
  readonly retryAfterSeconds: number | null;

  constructor(
    message: string,
    {
      cause,
      code = null,
      retryAfterSeconds = null,
      status = null,
    }: {
      cause?: unknown;
      code?: string | null;
      retryAfterSeconds?: number | null;
      status?: number | null;
    } = {}
  ) {
    super(message, { cause });
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** The seconds to wait before retrying, when `error` is the API's 429. */
export const rateLimitedFor = (error: unknown): number | null =>
  error instanceof ApiError && error.code === "rate_limited"
    ? error.retryAfterSeconds
    : null;

const retryAfter = (response: Response): number => {
  const seconds = Number(response.headers.get("Retry-After"));

  return Number.isFinite(seconds) && seconds > 0
    ? Math.ceil(seconds)
    : DEFAULT_RETRY_AFTER_SECONDS;
};

interface ApiErrorEnvelope {
  error: { code?: unknown; message?: unknown };
}

const isApiErrorEnvelope = (value: unknown): value is ApiErrorEnvelope =>
  value !== null &&
  typeof value === "object" &&
  "error" in value &&
  value.error !== null &&
  typeof value.error === "object";

const isErrorText = (value: unknown): value is string =>
  typeof value === "string";

/** The API's `{ error: { code, message } }`, or whatever of it can be read. */
const errorFrom = async (response: Response): Promise<ApiError> => {
  let code: string | null = null;
  let message = `Public API request failed (${response.status})`;

  try {
    const body: unknown = await response.json();

    if (isApiErrorEnvelope(body)) {
      const { code: errorCode, message: errorMessage } = body.error;

      if (isErrorText(errorCode)) {
        code = errorCode;
      }

      if (isErrorText(errorMessage)) {
        message = errorMessage;
      }
    }
  } catch {
    // Not the API's JSON (a proxy's error page): the status says enough.
  }

  return new ApiError(message, {
    code,
    retryAfterSeconds: response.status === 429 ? retryAfter(response) : null,
    status: response.status,
  });
};

export type PublicApiFetch = (
  url: string,
  init: RequestInit
) => Promise<Response>;

export interface PublicApiOptions {
  /**
   * `apps/api`'s base URL without a trailing slash, read on every call; an
   * empty string stands for one the caller's environment doesn't set.
   */
  baseUrl: () => string;
  /** Defaults to the global `fetch`, looked up per request. */
  fetch?: PublicApiFetch;
  /**
   * The bearer, resolved per request; `null` sends none. `fresh` asks for a
   * newly minted one, past any cache: the API refused the last one (401).
   */
  token: (options: { fresh: boolean }) => Promise<string | null>;
}

export type PublicApi = Client<paths>;

/**
 * A getter for the Public API client (`openapi-fetch`, typed from
 * `apps/api/openapi.json`). Every call sends the token as the bearer and
 * resolves to the 2xx answer; anything else rejects with an `ApiError`. A
 * 401 is sent once more with a freshly minted token, when that's another
 * one; without one the 401 stands. The getter throws an `ApiError` when the base URL is unset: no write
 * falls back to another path.
 */
export const createPublicApi = ({
  baseUrl,
  fetch: fetchImpl,
  token,
}: PublicApiOptions): (() => PublicApi) => {
  const fetchFor = fetchImpl ?? ((url, init) => globalThis.fetch(url, init));

  // openapi-fetch builds a `Request`, which is passed on as a URL and an init
  // so any `fetch` (expo/fetch, a test's fake) can take it.
  const send = async (request: Request): Promise<Response> => {
    const hasBody = request.method !== "GET" && request.method !== "HEAD";
    // Read once: a 401 sends it again.
    let body: string | undefined;

    const attempt = async (bearer: string | null): Promise<Response> => {
      const headers = new Headers(request.headers);

      if (bearer !== null && bearer !== "") {
        headers.set("Authorization", `Bearer ${bearer}`);
      }

      return await fetchFor(request.url, {
        body,
        headers,
        method: request.method,
        signal: request.signal,
      });
    };

    let bearer: string | null;
    let response: Response;

    // Inside the `try`: Clerk failing to refresh the token offline is a
    // network failure too.
    try {
      body = hasBody ? await request.text() : undefined;
      bearer = await token({ fresh: false });
      response = await attempt(bearer);
    } catch (error) {
      throw new ApiError("Network request failed", { cause: error });
    }

    // A request held up on its way (a stalled connection, a phone waking
    // from the background) can land after the short-lived token it was sent
    // with has expired: the API refuses it before doing anything, so it's
    // sent once more with a newly minted token. No new token (the same one,
    // none, or none to be had, signed out or offline) leaves the 401.
    if (response.status === 401 && bearer !== null && bearer !== "") {
      const fresh = await token({ fresh: true }).catch(() => null);

      if (fresh !== null && fresh !== "" && fresh !== bearer) {
        await response.body?.cancel().catch(() => undefined);

        try {
          response = await attempt(fresh);
        } catch (error) {
          throw new ApiError("Network request failed", { cause: error });
        }
      }
    }

    if (!response.ok) {
      throw await errorFrom(response);
    }

    return response;
  };

  let current: { client: PublicApi; url: string } | undefined;

  return () => {
    const url = baseUrl();

    if (!url) {
      throw new ApiError("The Public API base URL is not set");
    }

    if (current?.url !== url) {
      current = {
        client: createClient<paths>({ baseUrl: url, fetch: send }),
        url,
      };
    }

    return current.client;
  };
};
