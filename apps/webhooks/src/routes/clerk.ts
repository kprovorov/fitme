import { verifyWebhook } from "@clerk/backend/webhooks";
import type { WebhookEvent } from "@clerk/backend/webhooks";
import { Hono } from "hono";

export interface ClerkWebhookDeps {
  /** Resets every Arnold session recorded for the User. */
  deleteArnoldConversations: (userId: string) => Promise<void>;
  /** Deletes the User's person and their events in PostHog. */
  deletePosthogPerson: (userId: string) => Promise<void>;
  /** Deletes the User's customer, attributes included, in RevenueCat. */
  deleteRevenueCatCustomer: (userId: string) => Promise<void>;
  deleteUserData: (userId: string) => Promise<void>;
  /** Deletes the User, their claimed code and purchases at WinWinKit. */
  deleteWinWinKitUser: (userId: string) => Promise<void>;
  reportError: (error: Error) => Promise<void>;
  /** Unset fails every delivery with a reported 500, so Clerk keeps retrying. */
  signingSecret: string | undefined;
}

const errorBody = (code: string, message: string) => ({
  error: { code, message },
});

/**
 * Clerk's webhooks (Svix-signed). Only `user.deleted` acts: it wipes the
 * User's data, then (once that has committed and the id is retired) their
 * Arnold Conversations, then their person and events in PostHog, then their
 * customer in RevenueCat, then the User at WinWinKit (after RevenueCat, which
 * sends WinWinKit the purchases, so no late event brings them back there), each
 * step only once the one before has succeeded.
 * Every other event is acknowledged so Clerk doesn't retry it. There is no
 * svix-id dedupe: every step is idempotent.
 */
export const clerkRoutes = ({
  deleteArnoldConversations,
  deletePosthogPerson,
  deleteRevenueCatCustomer,
  deleteUserData,
  deleteWinWinKitUser,
  reportError,
  signingSecret,
}: ClerkWebhookDeps) =>
  new Hono().post("/", async (c) => {
    if (!signingSecret) {
      await reportError(new Error("Missing CLERK_WEBHOOK_SIGNING_SECRET"));

      return c.json(errorBody("internal_error", "Internal server error"), 500);
    }

    // Verified on the raw request, before anything reads the body
    let event: WebhookEvent;

    try {
      event = await verifyWebhook(c.req.raw, { signingSecret });
    } catch (error) {
      // Not reported: anyone can send a forged request. Logged so a wrong
      // secret in production is visible.
      console.warn("Rejected Clerk webhook", error);

      return c.json(errorBody("unauthorized", "Invalid signature"), 401);
    }

    if (event.type === "user.deleted" && event.data.id) {
      try {
        await deleteUserData(event.data.id);
        await deleteArnoldConversations(event.data.id);
        await deletePosthogPerson(event.data.id);
        await deleteRevenueCatCustomer(event.data.id);
        await deleteWinWinKitUser(event.data.id);
      } catch (error) {
        await reportError(
          error instanceof Error
            ? error
            : new Error("User data cleanup failed", { cause: error })
        );

        return c.json(
          errorBody("cleanup_failed", "User data cleanup failed"),
          500
        );
      }
    }

    return c.json({ received: true });
  });
