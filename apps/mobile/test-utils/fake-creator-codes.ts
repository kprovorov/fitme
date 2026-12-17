/**
 * The Creator codes behind the fakes (ADR 0032): the Creators WinWinKit
 * knows, by code, and each User's Creator code as Clerk's server holds it in
 * their public metadata. The fake Public API's `PUT /v1/creator-code` reads
 * and writes it, as the real route writes Clerk's metadata, and the fake
 * Clerk User only sees what it holds once the app reloads the User
 * (`user.reload()`), as on Clerk. A test serves Creators with
 * `serveCreators({ TESTMIKE: "Mike" })`; `after-each.ts` resets it.
 */
import type { CreatorCode } from "~/lib/creator-code";

let creators = new Map<string, string>();
let claimed = new Map<string, CreatorCode>();

export const fakeCreatorCodes = {
  /** The Creator an active code belongs to, matched in capitals. */
  creatorOf: (code: string): CreatorCode | null => {
    const name = creators.get(code);

    return name === undefined ? null : { code, name };
  },
  /** The User's Creator code as Clerk's server holds it, `null` for none. */
  heldBy: (userId: string): CreatorCode | null => claimed.get(userId) ?? null,
  /** Writes the User's Creator code, as the Public API writes Clerk's. */
  hold: (userId: string, creatorCode: CreatorCode | null) => {
    if (creatorCode === null) {
      claimed.delete(userId);
    } else {
      claimed.set(userId, creatorCode);
    }
  },
  reset: () => {
    creators = new Map();
    claimed = new Map();
  },
};

/** Serves these Creators, by code (in capitals) and name. */
export const serveCreators = (served: Readonly<Record<string, string>>) => {
  for (const [code, name] of Object.entries(served)) {
    creators.set(code, name);
  }
};
