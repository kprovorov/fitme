import { ApiError } from "@fitme/api-client";
import * as Sentry from "@sentry/react-native";
import { createMutation } from "react-query-kit";

import { getClerk } from "~/lib/clerk";
import type { CreatorCode } from "~/lib/creator-code";
import { publicApi } from "~/lib/public-api";

/**
 * Reloads the signed-in Clerk User, whose public metadata holds the Creator
 * code the Public API just wrote (or already held). A failed reload is
 * reported and changes nothing: the code is the server's either way.
 */
export const reloadClerkUser = async (): Promise<void> => {
  try {
    await getClerk().user?.reload();
  } catch (error) {
    Sentry.captureException(error);
  }
};

/**
 * Enters a Creator code (`PUT /v1/creator-code`, ADR 0032), then reloads the
 * Clerk User so the app reads it from their public metadata. Answers the
 * code in capitals and its Creator's name; a refusal rejects with the API's
 * `ApiError` (`unknown_creator_code`, `creator_code_already_set`,
 * `creator_codes_unavailable`, `rate_limited`), and so does a connection
 * that failed. The first code is final, and the same code sent again
 * answers the same, so a retry is safe.
 */
export const useApplyCreatorCodeMutation = createMutation<
  CreatorCode,
  { code: string }
>({
  mutationFn: async ({ code }) => {
    const { data } = await publicApi().PUT("/v1/creator-code", {
      body: { code },
    });

    if (!data) {
      throw new ApiError("Public API answered no Creator code");
    }

    await reloadClerkUser();

    return { code: data.data.code, name: data.data.creator_name };
  },
});
