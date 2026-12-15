interface WinWinKitUserDeleterOptions {
  /** WinWinKit's secret API key (`WINWINKIT_API_KEY`). */
  apiKey?: string | undefined;
  fetch?: typeof fetch;
}

/** The WinWinKit key from `env`: `WINWINKIT_API_KEY`. */
export const winWinKitConfig = (
  env: Record<string, string | undefined>
): Pick<WinWinKitUserDeleterOptions, "apiKey"> => ({
  apiKey: env.WINWINKIT_API_KEY,
});

const WINWINKIT_API = "https://api.winwinkit.com";
const DELETE_TIMEOUT_MS = 20_000;
const NOT_FOUND = 404;

/**
 * A Delete User request that got no answer. It carries the failure's kind
 * only, never the failure as its `cause`: fetch's own message can quote a
 * header value, the key included (an invalid one, such as with a newline),
 * and the error is logged and sent to Sentry whole.
 */
export class WinWinKitUnreachableError extends Error {
  override name = "WinWinKitUnreachableError";
}

/**
 * Deletes a User at WinWinKit through Delete User
 * (`DELETE /users/:app_user_id`, the secret key in `x-api-key`), the User id
 * being their app user id there (RevenueCat's customer id, which its webhook
 * sends WinWinKit). WinWinKit deletes them with their rewards, claimed codes
 * and transactions and answers 204; a User it doesn't have answers 404, which
 * counts as done, so a repeat is harmless. Any other answer, a network
 * failure, the timeout or a missing key throws, so account deletion never
 * skips WinWinKit. The key never goes into an error: a failed request is
 * named by its kind only, since fetch's own message can quote a header value.
 */
export const winWinKitUserDeleter =
  ({ apiKey, fetch = globalThis.fetch }: WinWinKitUserDeleterOptions) =>
  async (userId: string): Promise<void> => {
    if (!apiKey) {
      throw new Error("Missing WINWINKIT_API_KEY environment variable");
    }

    const url = new URL(`/users/${encodeURIComponent(userId)}`, WINWINKIT_API);

    let response: Response;

    try {
      response = await fetch(url, {
        headers: { "x-api-key": apiKey },
        method: "DELETE",
        signal: AbortSignal.timeout(DELETE_TIMEOUT_MS),
      });
    } catch (error) {
      const kind = error instanceof Error ? error.name : "unknown";

      throw new WinWinKitUnreachableError(
        `WinWinKit user deletion failed: no answer (${kind})`
      );
    }

    // Nothing in the answer is needed: dropping it frees the connection
    await response.body?.cancel();

    if (!response.ok && response.status !== NOT_FOUND) {
      throw new Error(
        `WinWinKit user deletion failed: HTTP ${response.status}`
      );
    }
  };
