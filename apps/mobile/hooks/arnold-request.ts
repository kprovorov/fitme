import { useSyncExternalStore } from "react";

/**
 * Each hand-over's own id, counted up: the last one given out, and the last
 * one a screen took. Neither the route's params nor the text can say that a
 * request was taken (FIT-1437). The params come back after they're cleared:
 * expo-router puts the ones a tab was first opened with back on its route
 * each time a screen over it closes (`transitionEnd` in its `useScreens`).
 * And the User may ask for the same twice.
 */
let lastHandOver = 0;
let lastTakenHandOver = 0;

/** The texts taken from a link, which has no id: each is sent once a run. */
const takenLinks = new Set<string>();

/**
 * How a screen hands Arnold a request: the Arnold tab with the message as
 * `initialMessage`, which the screen sends as the User's own (the plan form
 * does this), and `handOver`, the id it's sent once by, so each call is one
 * request, also with the same text. `afterPurchase` says it comes right after
 * a purchase (the new onboarding's paywall), so the screen keeps it until
 * Arnold has taken it and never answers it with a second paywall: whatever
 * stops it going out shows "Couldn't start your plan" with Try Again
 * (FIT-1321).
 */
export const arnoldRequestRoute = (
  text: string,
  { afterPurchase = false }: { afterPurchase?: boolean } = {}
) => {
  lastHandOver += 1;
  const params = { handOver: String(lastHandOver), initialMessage: text };

  return {
    params: afterPurchase ? { ...params, afterPurchase: "true" } : params,
    pathname: "/(tabs)/arnold",
  } as const;
};

/**
 * Takes the request the route's params hold, once: `false` for one taken
 * before, which they still hold on every later render and mount. One with no
 * `handOver` came from a link (a marketing Scene's).
 */
export const takeArnoldHandOver = (
  handOver: string | undefined,
  text: string
): boolean => {
  if (handOver === undefined) {
    const isNew = !takenLinks.has(text);
    takenLinks.add(text);

    return isNew;
  }

  const id = Number(handOver);

  if (!(id > lastTakenHandOver)) {
    return false;
  }

  lastTakenHandOver = id;

  return true;
};

/** The route param `arnoldRequestRoute` marks a request after a purchase with. */
export const isAfterPurchaseParam = (value: string | undefined) =>
  value === "true";

/**
 * Where a kept request stands: `waiting` to go out, `sending` while one
 * screen sends it (until Arnold echoes it, when it's forgotten), and
 * `failed` once it couldn't, until Try Again puts it back to `waiting`.
 */
export type KeptArnoldRequestStatus = "failed" | "sending" | "waiting";

export interface KeptArnoldRequest {
  /**
   * How many messages Arnold had echoed in the Conversation when it last
   * went into it, `null` before it ever did: its echo is looked for after
   * that, by its text, by whichever screen shows the Conversation, so a
   * runtime remounted before the echo still recognises a request Arnold has
   * taken rather than offer it again.
   */
  echoedBefore: number | null;
  /**
   * This handover's own id: a send answers for the request it sent, never
   * one handed over after it.
   */
  id: number;
  /**
   * Sent whatever the app thinks of the User's Fitme Pro: set by Try Again,
   * which lets Arnold decide, since the app's own read can lag a purchase.
   * Before that, a User the app reads as free isn't sent at all.
   */
  ignoreLocalPro: boolean;
  /** The Clerk User it was handed over for; nobody else ever sees it. */
  owner: string;
  status: KeptArnoldRequestStatus;
  text: string;
}

/**
 * The one request kept for Arnold after a purchase, in memory only (never
 * MMKV), outside the screen: it outlives the Arnold runtime, which buying
 * Pro remounts, and the tab being left and opened again.
 */
let kept: KeptArnoldRequest | null = null;
let nextId = 0;
const listeners = new Set<() => void>();

const set = (next: KeptArnoldRequest | null) => {
  kept = next;

  for (const listener of listeners) {
    listener();
  }
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

const keptFor = (owner: string): KeptArnoldRequest | null =>
  kept?.owner === owner ? kept : null;

/** Keeps `text` for `owner`, to go out once the screen can send it. */
export const keepArnoldRequest = (owner: string, text: string) => {
  nextId += 1;
  set({
    echoedBefore: null,
    id: nextId,
    ignoreLocalPro: false,
    owner,
    status: "waiting",
    text,
  });
};

/** A request handed over and not sent yet. */
interface WaitingArnoldRequest {
  id: number;
  owner: string;
  text: string;
}

/**
 * The requests waiting to be sent, oldest first, in memory only: one handed
 * over while a turn runs or the Conversation resumes goes out when that
 * ends, whatever the route's params hold by then, a later request included.
 */
let waiting: readonly WaitingArnoldRequest[] = [];

const setWaiting = (next: readonly WaitingArnoldRequest[]) => {
  waiting = next;

  for (const listener of listeners) {
    listener();
  }
};

/** Has `text` wait to be sent for `owner`, after what waits already. */
export const queueArnoldRequest = (owner: string, text: string) => {
  nextId += 1;
  setWaiting([...waiting, { id: nextId, owner, text }]);
};

/** The next request to send for `owner`, or none. */
export const useWaitingArnoldRequest = (owner: string) =>
  useSyncExternalStore(subscribe, () =>
    waiting.find((request) => request.owner === owner)
  );

/** Takes the waiting request `id` to send it, once: `false` if it's gone. */
export const claimWaitingArnoldRequest = (id: number): boolean => {
  const rest = waiting.filter((request) => request.id !== id);

  if (rest.length === waiting.length) {
    return false;
  }

  setWaiting(rest);

  return true;
};

/** The request kept for `owner`, or none: another User's is never theirs. */
export const useKeptArnoldRequest = (owner: string) =>
  useSyncExternalStore(subscribe, () => keptFor(owner));

/**
 * Takes the waiting request to send it, once: its id and text, or `null`
 * when there is none waiting (already taken, so a second caller sends
 * nothing).
 */
export const claimKeptArnoldRequest = (
  owner: string
): { id: number; text: string } | null => {
  const request = keptFor(owner);

  if (request?.status !== "waiting") {
    return null;
  }

  set({ ...request, status: "sending" });

  return { id: request.id, text: request.text };
};

/** The request `id` went into the Conversation after `echoedBefore` echoes. */
export const markKeptArnoldRequestSent = (
  owner: string,
  id: number,
  echoedBefore: number
) => {
  const request = keptFor(owner);

  if (request?.id === id) {
    set({ ...request, echoedBefore });
  }
};

/** The request `id` couldn't go out: kept, for Try Again. */
export const failKeptArnoldRequest = (owner: string, id: number) => {
  const request = keptFor(owner);

  if (request?.id === id && request.status !== "failed") {
    set({ ...request, status: "failed" });
  }
};

/**
 * Try Again: a failed request waits to go out again, whatever the app reads
 * of the User's Fitme Pro. `false` when there was nothing failed to retry,
 * so a second tap sends nothing more.
 */
export const retryKeptArnoldRequest = (owner: string): boolean => {
  const request = keptFor(owner);

  if (request?.status !== "failed") {
    return false;
  }

  set({ ...request, ignoreLocalPro: true, status: "waiting" });

  return true;
};

/**
 * Arnold has taken the request `id`: it's his, and never offered again, also
 * once a send whose answer was lost had already counted it failed.
 */
export const forgetKeptArnoldRequest = (owner: string, id: number) => {
  if (keptFor(owner)?.id === id) {
    set(null);
  }
};

/**
 * The User Arnold took a request kept after a purchase from, so has Fitme
 * Pro as far as he's concerned, while the app's own read can still lag the
 * purchase: the screen doesn't answer their next message with a paywall on
 * that read alone. In memory only, for the one User, until a refusal of
 * Arnold's says otherwise or they sign out.
 */
let confirmedOwner: string | null = null;

/** Arnold took `owner`'s kept request: his own check let them through. */
export const confirmArnoldAccess = (owner: string) => {
  if (confirmedOwner !== owner) {
    confirmedOwner = owner;
    set(kept);
  }
};

/** Arnold refused `owner` for no Pro after all: the app's read stands. */
export const forgetArnoldAccess = (owner: string) => {
  if (confirmedOwner === owner) {
    confirmedOwner = null;
    set(kept);
  }
};

/** Whether Arnold has let `owner` through since the app last knew. */
export const useArnoldAccessConfirmed = (owner: string) =>
  useSyncExternalStore(subscribe, () => confirmedOwner === owner);

/**
 * On sign-out: whoever signs in next never meets any of it, a request handed
 * over that no screen had taken yet included.
 */
export const clearArnoldRequests = () => {
  confirmedOwner = null;
  lastTakenHandOver = lastHandOver;
  waiting = [];
  set(null);
};

/** For tests: a new run of the app, no link taken yet. */
export const resetArnoldRequests = () => {
  takenLinks.clear();
  clearArnoldRequests();
};
