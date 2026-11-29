import { z } from "zod";

import { storage } from "~/lib/mmkv";

/**
 * The Plan Proposals whose events the app has sent, per Clerk User, by tool
 * call id (`useArnoldPlanProposals`): those suggested, and those whose save
 * it counted. Kept on the device because the saved Conversation lags a live
 * one: it is rewritten only once a turn finishes, so a screen reopened before
 * Arnold's answer finished would get a proposal or a save it already counted
 * back from the resume, and send its events again. Ids only, nothing of the
 * proposal itself, which is read from the Conversation alone (ADR 0027).
 */
export interface CountedProposals {
  saved: string[];
  suggested: string[];
}

/** How many ids of each kind are kept: the newest, far past one Conversation's. */
const MAX_COUNTED = 100;

const countedKey = (userId: string) => `arnold.planProposals.v1.${userId}`;

const CountedSchema = z.object({
  saved: z.array(z.string()).catch([]),
  suggested: z.array(z.string()).catch([]),
});

/** The ids this User's events were sent for; none for a value it can't read. */
export const countedProposals = (userId: string): CountedProposals => {
  const raw = storage.getString(countedKey(userId));

  if (raw === undefined) {
    return { saved: [], suggested: [] };
  }

  try {
    const parsed = CountedSchema.safeParse(JSON.parse(raw));

    return parsed.success ? parsed.data : { saved: [], suggested: [] };
  } catch {
    return { saved: [], suggested: [] };
  }
};

/** Keeps the ids, the newest `MAX_COUNTED` of each kind. */
export const rememberCountedProposals = (
  userId: string,
  { saved, suggested }: CountedProposals
) => {
  storage.set(
    countedKey(userId),
    JSON.stringify({
      saved: saved.slice(-MAX_COUNTED),
      suggested: suggested.slice(-MAX_COUNTED),
    })
  );
};

/** Forgets them, with the Conversation they were counted in. */
export const forgetCountedProposals = (userId: string) => {
  storage.remove(countedKey(userId));
};
