import { createHash, timingSafeEqual } from "node:crypto";

import {
  extractBearerToken,
  ForbiddenError,
  withAuthChallenges,
} from "eve/channels/auth";
import type { AuthFn } from "eve/channels/auth";
import type { EveSessionAccess } from "eve/channels/eve";

interface AccountDeletionResetOptions {
  /**
   * The shared secret apps/webhooks sends; defaults to `ARNOLD_RESET_SECRET`.
   */
  secret?: () => string | undefined;
}

// Anything shorter isn't a generated secret (`openssl rand -hex 32` is 64).
const MIN_SECRET_LENGTH = 32;

const RESET_ROUTE = /^\/eve\/v1\/session\/[^/]+\/reset$/u;

const digest = (value: string) => createHash("sha256").update(value).digest();

const isResetRequest = (request: Request) =>
  request.method === "POST" && RESET_ROUTE.test(new URL(request.url).pathname);

/** The principal the reset secret authenticates as. */
const ACCOUNT_DELETION = {
  attributes: {},
  authenticator: "account-deletion",
  principalId: "account-deletion",
  principalType: "service",
} as const;

/**
 * Route auth for account deletion: apps/webhooks resets a deleted User's
 * Arnold sessions with `Authorization: Bearer <ARNOLD_RESET_SECRET>`. The
 * secret only ever resets: on any other route it answers 403, so it can't
 * read, continue or start a Conversation. Any other bearer skips, so the walk
 * moves on to the Clerk session check. Unset (or too short), it accepts
 * nothing.
 */
export const accountDeletionReset = ({
  secret = () => process.env.ARNOLD_RESET_SECRET,
}: AccountDeletionResetOptions = {}): AuthFn =>
  withAuthChallenges(
    (request) => {
      const expected = secret();
      const token = extractBearerToken(request.headers.get("authorization"));

      if (
        expected === undefined ||
        expected.length < MIN_SECRET_LENGTH ||
        token === null ||
        token === ""
      ) {
        return null;
      }

      // Compared as digests: equal length, constant time
      if (!timingSafeEqual(digest(token), digest(expected))) {
        return null;
      }

      if (!isResetRequest(request)) {
        throw new ForbiddenError({
          message: "This credential only resets sessions.",
        });
      }

      return ACCOUNT_DELETION;
    },
    [{ scheme: "Bearer" }]
  );

/**
 * The channel's `sessionAccess`: since eve 1.10 a session's routes serve only
 * its members, the principals recorded when it was created (the User), and
 * answer anyone else as if the session didn't exist. The reset secret never
 * creates a session, so this admits it, on the reset route only, to the
 * sessions apps/webhooks resets for account deletion. Without it the reset
 * answers 409 session_not_active, which apps/webhooks reads as already ended,
 * and the Conversation would stay resumable. Nobody else is admitted.
 */
export const accountDeletionSessionAccess: EveSessionAccess = (
  caller,
  { request }
) =>
  caller.authenticator === ACCOUNT_DELETION.authenticator &&
  caller.principalId === ACCOUNT_DELETION.principalId &&
  caller.principalType === ACCOUNT_DELETION.principalType &&
  isResetRequest(request);
