import { useAuth } from "@clerk/expo";
import { rateLimitedFor } from "@fitme/api-client";
import * as Sentry from "@sentry/react-native";
import { MutationObserver } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { useMemo, useSyncExternalStore } from "react";

import { useChangeProfileMutation } from "~/hooks/mutations/profiles";
import type { ProfileChange } from "~/hooks/mutations/profiles";
import {
  NO_CHANGES,
  profileChangesQueue,
  profileChangesQueueOf,
  setProfileChanges,
  subscribeToProfileChanges,
} from "~/hooks/profile-change-queue";
import type { ProfileChangesQueue } from "~/hooks/profile-change-queue";
import { useProfileQuery } from "~/hooks/queries/profiles";
import { invalidateWeighedQueries } from "~/hooks/queries/settings";
import { withProfileChange } from "~/lib/profile-change";
import { signedInUserId } from "~/lib/write-answers";

/** Whether `own` is still the one to save: its User signed in all along. */
const isCurrent = (own: ProfileChangesQueue) =>
  profileChangesQueue() === own && signedInUserId() === own.userId;

/**
 * Saves what's waiting, first to last, whatever is added meanwhile included.
 * Answers whether everything got saved: a failure stops it, and so does
 * another User, or none, being signed in, whose changes these aren't.
 */
const saveInOrder = async (
  client: QueryClient,
  own: ProfileChangesQueue
): Promise<boolean> => {
  const [change] = own.state.changes;

  if (!isCurrent(own)) {
    return false;
  }

  if (change === undefined) {
    return true;
  }

  try {
    await new MutationObserver(
      client,
      useChangeProfileMutation.getOptions()
    ).mutate(change);
  } catch (error) {
    if (isCurrent(own)) {
      // Too many requests is the User's to wait out, not a bug.
      if (rateLimitedFor(error) === null) {
        Sentry.captureException(error);
      }

      setProfileChanges(own, {
        ...own.state,
        failure: error instanceof Error ? error : new Error(String(error)),
      });
    }

    return false;
  }

  if (!isCurrent(own)) {
    return false;
  }

  setProfileChanges(own, { ...own.state, changes: own.state.changes.slice(1) });

  // A change of units converted every weight the User has logged, not only
  // the Profile's (a height or weight always says its units, changed or not).
  if (change.measurement_system !== undefined) {
    void invalidateWeighedQueries(client);
  }

  return await saveInOrder(client, own);
};

/**
 * Saves every change made so far and answers whether they all got saved:
 * joins the saving under way, or goes on from the change that failed.
 */
export const saveProfileChanges = (client: QueryClient): Promise<boolean> => {
  const own = profileChangesQueue();

  // None made, or another User's, which aren't this one's to wait for.
  if (own === null || own.userId !== signedInUserId()) {
    return Promise.resolve(signedInUserId() !== null);
  }

  if (own.saving === null) {
    if (own.state.failure !== null) {
      setProfileChanges(own, { ...own.state, failure: null });
    }

    own.saving = saveInOrder(client, own).finally(() => {
      own.saving = null;
    });
  }

  return own.saving;
};

/** Makes a change of the signed-in User's Profile: shown now, saved in turn. */
export const changeProfile = (client: QueryClient, change: ProfileChange) => {
  const userId = signedInUserId();

  if (userId === null) {
    return;
  }

  const own = profileChangesQueueOf(userId);

  setProfileChanges(own, {
    ...own.state,
    changes: [...own.state.changes, change],
  });
  void saveProfileChanges(client);
};

/**
 * The signed-in User's Profile with the changes not saved yet on top, as the
 * summary and its wheels show it, and why saving them failed, if it did.
 * `null` without a Profile, `undefined` until it has been read.
 */
export const useChangedProfile = () => {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const query = useProfileQuery({ enabled: !!isSignedIn });

  const { changes, failure } = useSyncExternalStore(
    subscribeToProfileChanges,
    () => {
      const own = profileChangesQueue();

      return own !== null && own.userId === userId ? own.state : NO_CHANGES;
    }
  );

  const saved = query.data;

  const profile = useMemo(() => {
    let changed = saved;

    for (const change of changes) {
      changed &&= withProfileChange(changed, change);
    }

    return changed;
  }, [changes, saved]);

  return {
    failure,
    /** The Profile's own read, for its loading and failed states. */
    isFetching: query.isFetching,
    isSignedOut: isLoaded && !isSignedIn,
    loadError: saved === undefined ? query.error : null,
    profile,
    reload: query.refetch,
  };
};
