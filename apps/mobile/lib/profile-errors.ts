import { rateLimitedFor } from "@fitme/api-client";
import type { Translator } from "@fitme/i18n";

/**
 * What a failed save shows, in the App language: the wait when there were too
 * many requests, never the API's own message.
 */
export const profileSaveErrorMessage = (t: Translator["t"], error: unknown) => {
  const seconds = rateLimitedFor(error);

  return seconds === null
    ? t("profileForm.errors.saveFailed")
    : t("profileForm.errors.saveRateLimited", { seconds });
};
