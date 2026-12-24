import type { ProfileChange } from "~/hooks/mutations/profiles";

/**
 * The onboarding summary's changes to the saved Profile, each saved as it's
 * made (project "New onboarding", Summary). They're kept here, in memory only
 * and outside React, since the summary and the wheels it opens both make them
 * and a save outlives the wheel that started it. They're saved one at a time,
 * in the order they were made, never merged: a height or weight is only right
 * in the units it was picked in, and a later pick must land last. A failed
 * save stops there with everything after it still waiting, for Try Again (or
 * the next change) to go on from.
 */
export interface ProfileChangesState {
  /** The changes not saved yet, oldest first; the first one is being saved. */
  readonly changes: readonly ProfileChange[];
  /** Why the first change couldn't be saved, or none while it's being tried. */
  readonly failure: Error | null;
}

/** One User's changes, dropped with the User. */
export interface ProfileChangesQueue {
  /** The saving under way, answering whether everything got saved. */
  saving: Promise<boolean> | null;
  state: ProfileChangesState;
  readonly userId: string;
}

export const NO_CHANGES: ProfileChangesState = { changes: [], failure: null };

let queue: ProfileChangesQueue | null = null;

/** The changes waiting, or none made yet. */
export const profileChangesQueue = () => queue;

const listeners = new Set<() => void>();

const notify = () => {
  for (const listener of listeners) {
    listener();
  }
};

/** Calls `listener` whenever the changes change; answers the unsubscribe. */
export const subscribeToProfileChanges = (listener: () => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

/** Forgets every change: on sign-out, nothing of the User's is left to save. */
export const forgetProfileChanges = () => {
  if (queue !== null) {
    queue = null;
    notify();
  }
};

/** `userId`'s changes, another User's dropped. */
export const profileChangesQueueOf = (userId: string): ProfileChangesQueue => {
  if (queue?.userId !== userId) {
    queue = { saving: null, state: NO_CHANGES, userId };
  }

  return queue;
};

export const setProfileChanges = (
  own: ProfileChangesQueue,
  state: ProfileChangesState
) => {
  own.state = state;
  notify();
};
