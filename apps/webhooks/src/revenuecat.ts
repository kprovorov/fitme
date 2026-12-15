interface RevenueCatCustomerDeleterOptions {
  /**
   * A RevenueCat API v2 secret key with only
   * `customer_information:customers:read_write`
   * (`REVENUECAT_CUSTOMER_DELETION_KEY`).
   */
  apiKey?: string | undefined;
  fetch?: typeof fetch;
  /** The RevenueCat project's id (`REVENUECAT_PROJECT_ID`). */
  projectId?: string | undefined;
}

/**
 * The RevenueCat key and project id from `env`:
 * `REVENUECAT_CUSTOMER_DELETION_KEY` and `REVENUECAT_PROJECT_ID`. Never
 * Arnold's `REVENUECAT_SECRET_KEY`, a v1 key that can do everything.
 */
export const revenueCatConfig = (
  env: Record<string, string | undefined>
): Pick<RevenueCatCustomerDeleterOptions, "apiKey" | "projectId"> => ({
  apiKey: env.REVENUECAT_CUSTOMER_DELETION_KEY,
  projectId: env.REVENUECAT_PROJECT_ID,
});

const REVENUECAT_API = "https://api.revenuecat.com";
const DELETE_TIMEOUT_MS = 20_000;
const NOT_FOUND = 404;

/**
 * Deletes a User's customer in RevenueCat through API v2
 * (`DELETE /v2/projects/:project/customers/:id`), the User id being the
 * customer's App User ID (the app logs in to RevenueCat with it). RevenueCat
 * answers 200 and deletes in the background, the customer's attributes
 * (email, name) and purchase history with it; a customer it doesn't have
 * answers 404, which counts as done, so a repeat is harmless. Any other
 * answer, a network failure or a missing key or project id throws, so account
 * deletion never skips RevenueCat. The key never goes into an error.
 */
export const revenueCatCustomerDeleter =
  ({
    apiKey,
    fetch = globalThis.fetch,
    projectId,
  }: RevenueCatCustomerDeleterOptions) =>
  async (userId: string): Promise<void> => {
    if (!apiKey) {
      throw new Error(
        "Missing REVENUECAT_CUSTOMER_DELETION_KEY environment variable"
      );
    }

    if (!projectId) {
      throw new Error("Missing REVENUECAT_PROJECT_ID environment variable");
    }

    const url = new URL(
      `/v2/projects/${encodeURIComponent(projectId)}/customers/${encodeURIComponent(userId)}`,
      REVENUECAT_API
    );

    const response = await fetch(url, {
      headers: { authorization: `Bearer ${apiKey}` },
      method: "DELETE",
      signal: AbortSignal.timeout(DELETE_TIMEOUT_MS),
    });

    // Nothing in the answer is needed: dropping it frees the connection
    await response.body?.cancel();

    if (!response.ok && response.status !== NOT_FOUND) {
      throw new Error(
        `RevenueCat customer deletion failed: HTTP ${response.status}`
      );
    }
  };
