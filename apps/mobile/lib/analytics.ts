/**
 * **The one way to send product analytics**: `analytics.send` an event,
 * `identify` the User, `reset` on sign-out and `screen` for a screen opened.
 * `components/auth-sync.tsx` is the one caller of `identify` and `reset`: it
 * identifies whoever Clerk has signed in and resets whenever it sees nobody
 * signed in, however the session ended.
 * Every event is typed from `AnalyticsEvents`, the tracking plan: a name or a
 * property that isn't there fails the typecheck. It forwards to PostHog's
 * React Native SDK, of which it is the only importer, through one standalone
 * client (no PostHog provider in the tree, so no touch autocapture), and sends
 * nothing unless `shouldSendAnalytics` (`~/lib/analytics-decision`) says so.
 */
import type {
  ExperienceLevel,
  Gender,
  Goal,
  MeasurementSystem,
  Place,
} from "@fitme/core";
import { PostHog } from "posthog-react-native";
import type {
  PostHogCustomStorage,
  PostHogOptions,
} from "posthog-react-native";

import type { PlanSource } from "~/hooks/queries/plans";
import type { DiscardSource } from "~/hooks/queries/workout-sessions";
import {
  analyticsDecisionOverride,
  shouldSendAnalytics,
} from "~/lib/analytics-decision";
import { IS_E2E } from "~/lib/constants";
import { storage } from "~/lib/mmkv";
import type { ExerciseChangeKind } from "~/lib/plan-changes";

/** The Plan Update a finished Workout Session offered (`planUpdateProperties`). */
interface PlanUpdateProperties {
  plan_id: string | undefined;
  routine_id: string | undefined;
  workout_id: string;
}

/**
 * How many Exercise changes of each kind it offered (`countPlanChanges`):
 * never a count of sets added or removed, which it doesn't offer.
 */
type PlanChangeCounts = Record<ExerciseChangeKind, number>;

/**
 * The Plan and Routine a Workout Session was started from, each left out once
 * it's gone (`workoutSessionProperties`).
 */
interface WorkoutSessionProperties {
  plan_id?: string;
  routine_id?: string;
}

/**
 * What a Plan Proposal holds (ADR 0027): a whole new Plan or a change to one,
 * and how many Routines, Exercises and sets it sends. Counts only: never a
 * name, an Exercise, a weight or any text of the Conversation.
 */
export interface PlanProposalProperties {
  exercise_count: number;
  kind: "change" | "new_plan";
  routine_count: number;
  set_count: number;
}

/** What a Note is on: an Exercise, or a logged set. Never the note's text. */
type NoteTarget = "exercise" | "set";

/**
 * Where the paywall was opened from (`~/lib/paywall`): Profile's or the
 * Subscription screen's upgrade, Create Plan's Ask Arnold, Arnold's send
 * gate (a message, a starter or the planner's), a turn Arnold refused, the
 * new onboarding's way out, or a Creator code accepted in onboarding's promo
 * code step or sheet or the Subscription screen's promo code sheet.
 */
export type PaywallSource =
  | "arnold_refused_turn"
  | "arnold_send"
  | "create_plan"
  | "onboarding"
  | "onboarding_creator_code"
  | "profile"
  | "subscription"
  | "subscription_creator_code";

/**
 * Why a Creator code wasn't taken: no active Creator has it, the User
 * already has another, it couldn't be checked (the API or the connection),
 * or the User sent too many requests. Never the text they typed.
 */
export type CreatorCodeRefusal =
  | "already_has_code"
  | "rate_limited"
  | "unavailable"
  | "unknown_code";

/**
 * Every event the app sends, with its properties (`undefined` for none).
 * The names and property names are the ones already in the history, kept
 * exactly as they are (ADR 0026): `exercise_id` holds a Workout Exercise's
 * id and `weight_unit` the measurement system. There are two exceptions. The
 * Routine (ADR 0029): `routine_id` and `routine_count` replaced `workout_id`
 * and `workout_count`, while the `Workout …` events keep their names, since
 * they're about the Workout. And the Workout (ADR 0036): `workout_id` replaced
 * `workout_session_id` and `session_id`. Events up to 2026-12-09 hold a
 * Routine's id under that name, so a query on it starts after that day.
 */
export interface AnalyticsEvents {
  "Arnold Attachment Sent": { count: number };
  /**
   * A message Arnold took (echoed): typed, a starter or the planner's.
   * Never its text or its Attachments.
   */
  "Arnold Message Sent": undefined;
  /** A Creator code the Public API took, in capitals as it answered it. */
  "Creator Code Accepted": { code: string };
  /** A Creator code that wasn't taken: the reason alone, never the text. */
  "Creator Code Refused": { reason: CreatorCodeRefusal };
  "Exercise Added": { exercise_slug: string; workout_id: string };
  "Exercise Deleted": { exercise_id: string; workout_id: string };
  "Exercise Replaced": { exercise_slug: string; workout_id: string };
  "Note Cleared": { target: NoteTarget };
  "Note Saved": { target: NoteTarget };
  /** The paywall shown, and the screen that sent the User to it. */
  "Paywall Opened": { source: PaywallSource };
  "Plan Activated": { plan_id: string };
  "Plan Deleted": { plan_id: string };
  "Plan Edited": { plan_id: string };
  "Plan Proposal Accepted": PlanProposalProperties;
  "Plan Proposal Declined": PlanProposalProperties;
  /** A Plan Proposal arriving live, never one a reopened screen replays. */
  "Plan Proposal Suggested": PlanProposalProperties;
  "Plan Saved": { plan_id: string; source: PlanSource };
  "Plan Update Accepted": PlanUpdateProperties;
  "Plan Update Declined": PlanUpdateProperties;
  "Plan Update Suggested": PlanChangeCounts & PlanUpdateProperties;
  /**
   * A Profile filled in by onboarding: each answer given, an answer the User
   * didn't give left out, and the measurement system as `weight_unit`.
   */
  "Profile Filled": {
    age?: number;
    experience_level?: ExperienceLevel;
    frequency?: number;
    gender?: Gender;
    goal?: Goal;
    place?: Place;
    weight_unit: MeasurementSystem;
    workout_duration?: number;
  };
  "Set Removed": { exercise_id: string; logged: boolean; workout_id: string };
  /** A logged set, never its reps or weight: training results stay ours. */
  "Set Tracked": { exercise_id: string };
  "User Deleted Account": undefined;
  "User Logged In": undefined;
  "User Logged Out": undefined;
  "User Registered": undefined;
  /** A Workout Session finished by the app, not a repeat finish. */
  "Workout Completed": WorkoutSessionProperties;
  "Workout Discarded": { logged_set_count: number; source: DiscardSource };
  /** A new Workout Session, not one resumed or a refused start. */
  "Workout Started": WorkoutSessionProperties;
}

export type AnalyticsEventName = keyof AnalyticsEvents;

/**
 * `Workout Started` and `Workout Completed`'s properties from the API's
 * answer: the Plan and Routine it names, each left out once it's gone.
 */
export const workoutSessionProperties = ({
  plan,
  routine,
}: {
  plan: { id: string } | null;
  routine: { id: string } | null;
}): WorkoutSessionProperties => {
  const properties: WorkoutSessionProperties = {};

  if (plan) {
    properties.plan_id = plan.id;
  }

  if (routine) {
    properties.routine_id = routine.id;
  }

  return properties;
};

/** An event's properties as `send`'s arguments: none for an event without. */
type EventArguments<Name extends AnalyticsEventName> =
  AnalyticsEvents[Name] extends undefined
    ? []
    : [properties: AnalyticsEvents[Name]];

/**
 * What the User is known by, beside their id: their email and name from
 * Clerk and, once they have a Profile, its measurement system (the Profile's
 * own value, never a default).
 */
export interface AnalyticsTraits {
  email?: string;
  measurement_system?: MeasurementSystem;
  name?: string;
}

/** The options the client is built with; the fake SDK records them. */
export type AnalyticsClientOptions = PostHogOptions;

/**
 * The SDK's state (its ids and the queue of events not sent yet) in the app's
 * own MMKV instance, rather than in a file of its own. The SDK keeps it under
 * a key per project token (`.posthog-rn-<token>.json`); on its first launch
 * 5.0 copies 4.x's shared `.posthog-rn.json` there, so a User keeps their id
 * and unsent events, then removes the old key through `removeItem`.
 */
const mmkvStorage: PostHogCustomStorage = {
  getItem: (key) => storage.getString(key) ?? null,
  removeItem: (key) => {
    storage.remove(key);
  },
  setItem: (key, value) => {
    storage.set(key, value);
  },
};

const clientOptions = (host: string | undefined): AnalyticsClientOptions => ({
  // Application Installed, Updated, Opened (`from_background` true on a return
  // from the background) and Backgrounded.
  captureAppLifecycleEvents: true,
  customStorage: mmkvStorage,
  enableSessionReplay: false,
  // Sentry reports the app's errors.
  errorTracking: { autocapture: false },
  // Unset: the SDK's own default host.
  host: host || undefined,
  preloadFeatureFlags: false,
});

const posthogKey = (): string => process.env.EXPO_PUBLIC_POSTHOG_KEY ?? "";

const sends = (): boolean =>
  posthogKey() !== "" &&
  (analyticsDecisionOverride() ??
    shouldSendAnalytics({
      hasKey: true,
      isDevelopment: __DEV__,
      isE2E: IS_E2E,
    }));

let built: { client: PostHog; key: string } | null = null;

/**
 * The one client, built on first use and only while the app sends: never
 * without a key, which the SDK logs as an error (a red toast in a dev build).
 * Rebuilt only if the key changes, which happens in tests alone.
 */
const client = (): PostHog | null => {
  if (!sends()) {
    return null;
  }

  const key = posthogKey();

  if (built?.key !== key) {
    built = {
      client: new PostHog(
        key,
        clientOptions(process.env.EXPO_PUBLIC_POSTHOG_HOST)
      ),
      key,
    };
  }

  return built.client;
};

/** Properties as the SDK's `capture` and `identify` take them. */
type SdkProperties = Parameters<PostHog["capture"]>[1];

/**
 * Properties or traits as the SDK takes them: its properties type
 * declares an index signature, which no object type alias of ours gets
 * implicitly.
 */
const asProperties = (
  values: AnalyticsEvents[AnalyticsEventName] | AnalyticsTraits
): SdkProperties =>
  // SAFETY: every property and trait type above holds only strings, numbers,
  // booleans or undefined, each a JSON value.
  values as SdkProperties;

/**
 * The User this device's analytics identity belongs to, kept beside the
 * SDK's own state so it outlives a restart: a session that ended while the
 * app was closed is still reset at the next launch, and a launch with nobody
 * signed in and nobody identified resets nothing (the anonymous id, and with
 * it the install-to-registration funnel, stays).
 */
const IDENTIFIED_USER_KEY = "analytics.identifiedUser";

/** Events waiting for the next reset, to go out anonymous. */
let afterReset: AnalyticsEventName[] = [];

const capture = (
  name: AnalyticsEventName,
  properties?: AnalyticsEvents[AnalyticsEventName]
): void => {
  client()?.capture(name, properties && asProperties(properties));
};

const isIdentified = (): boolean =>
  storage.getString(IDENTIFIED_USER_KEY) !== undefined;

export const analytics = {
  identify: (userId: string, traits: AnalyticsTraits): Promise<void> => {
    const sdk = client();

    if (sdk) {
      sdk.identify(userId, asProperties(traits));
      storage.set(IDENTIFIED_USER_KEY, userId);
    }

    return Promise.resolve();
  },

  /**
   * Back to an anonymous identity, once per sign-out: nothing happens when
   * nobody is identified on this device, so it's safe to call on every
   * render that finds nobody signed in. Then sends what `sendAfterReset`
   * held.
   */
  reset: (): Promise<void> => {
    if (isIdentified()) {
      client()?.reset();
      storage.remove(IDENTIFIED_USER_KEY);
    }

    const held = afterReset;
    afterReset = [];

    for (const name of held) {
      capture(name);
    }

    return Promise.resolve();
  },

  /** A screen opened, by its name. */
  screen: (name: string): Promise<void> =>
    client()?.screen(name) ?? Promise.resolve(),

  send: <Name extends AnalyticsEventName>(
    name: Name,
    ...[properties]: EventArguments<Name>
  ): Promise<void> => {
    capture(name, properties);

    return Promise.resolve();
  },

  /**
   * Sends an event anonymously, once the identity has been reset (at once
   * when nobody is identified): an event that must not carry the User's id,
   * such as an account deletion, which under that id could reach PostHog
   * after the webhook deleted the person and bring them back.
   */
  sendAfterReset: (name: SignedOutEventName): Promise<void> => {
    if (isIdentified()) {
      afterReset.push(name);
    } else {
      capture(name);
    }

    return Promise.resolve();
  },
};

/** Events without properties, which `sendAfterReset` takes. */
type SignedOutEventName = {
  [Name in AnalyticsEventName]: AnalyticsEvents[Name] extends undefined
    ? Name
    : never;
}[AnalyticsEventName];

/** Forgets the identity and the held events; for `test-utils/after-each.ts`. */
export const resetAnalyticsIdentity = (): void => {
  storage.remove(IDENTIFIED_USER_KEY);
  afterReset = [];
};

// Built at startup, not at the first event, so the app's lifecycle events
// (Application Opened among them) are captured from launch.
client();
