import type { MuscleGroup } from "@fitme/core/models";
import type { LibraryBundle } from "@fitme/library-bundle";
import { memoryRateLimiter } from "@fitme/rate-limit";

import { createApp } from "../create-app.js";
import type { AppDeps } from "../create-app.js";
import type { CreatorCodeStore } from "../creator-code-store.js";
import type { CreatorCodes } from "../creator-codes.js";
import type { Library } from "../exercise-library.js";
import type { RateLimiter } from "../rate-limit.js";
import type { UserServices } from "../services.js";
import { clerkInstance, clerkToken } from "./clerk.js";
import {
  bundleExercise,
  bundleWith,
  testExerciseLibrary,
} from "./exercise-library.js";
import type { ExerciseLibraryLoads } from "./exercise-library.js";

/** The Clerk instance the test app trusts. */
export const clerk = clerkInstance();

/** `Authorization: Bearer` with a session token for `userId` from the trusted instance. */
export const signedInAs = (
  userId: string,
  claims: Parameters<typeof clerkToken>[1] = {}
) => ({
  authorization: `Bearer ${clerkToken(clerk.privateKey, { sub: userId, ...claims })}`,
});

/**
 * Services that answer only what a test fakes: calling any other method fails
 * the request (and so the test) with a reported 500.
 */
export const fakeServices = (faked: Partial<UserServices>): UserServices =>
  // SAFETY: Supplied methods match UserServices; the proxy replaces missing methods with a throwing fallback.
  new Proxy(faked as UserServices, {
    get: (target, method: string) =>
      // SAFETY: Service callers use UserServices keys; missing methods use the throwing fallback below.
      target[method as keyof UserServices] ??
      (() => {
        throw new Error(`Unfaked service method: ${method}`);
      }),
  });

/** A stand-in for a dependency a test didn't fake: asking it fails the request. */
const unfaked = (what: string) => () => {
  throw new Error(`Unfaked ${what}`);
};

/** An Exercise the test Library knows: its slug and primary muscle groups. */
export interface TestExercise {
  muscle_groups: MuscleGroup[];
  slug: string;
}

/**
 * An Exercise the test Library knows, by slug (quadriceps unless told
 * otherwise), for the new Library the writes check slugs against
 * (`exerciseBundleOf`).
 */
export const libraryExercise = (
  slug: string,
  muscleGroups: MuscleGroup[] = ["quadriceps"]
): TestExercise => ({ muscle_groups: muscleGroups, slug });

/**
 * The new Library's test bundle carrying `exercises` (with their muscle
 * groups) beside `TEST_EXERCISE_BUNDLE`'s own.
 */
export const exerciseBundleOf = (
  exercises: readonly TestExercise[]
): LibraryBundle =>
  bundleWith(
    exercises.map((exercise) =>
      bundleExercise(exercise.slug, exercise.muscle_groups)
    )
  );

/** The Exercises the test app's Library knows by default. */
export const KNOWN_SLUGS = ["barbell-back-squat", "barbell-deadlift"];

/**
 * The new Library over `exerciseBundleOf(exercises)` (`exerciseLibrary`),
 * that a test can swap for a cold one that can't load (`goCold`, answering
 * the error it reports), and back (`reset`), for suites sharing one app
 * across tests.
 */
export const switchableLibrary = (
  exercises: readonly TestExercise[],
  { reportError }: { reportError: (error: Error) => Promise<void> }
) => {
  const bundle = exerciseBundleOf(exercises);
  const warm = testExerciseLibrary({ bundle, reportError }).library;
  let current = warm;

  const exerciseLibrary: Library = { get: () => current.get() };

  return {
    exerciseLibrary,
    goCold: () => {
      const cold = testExerciseLibrary({
        bundle,
        loading: "fail",
        reportError,
      });

      current = cold.library;

      return cold.state.outage;
    },
    reset: () => {
      current = warm;
    },
  };
};

/**
 * The app over fake services and the new Library over `exerciseBundleOf`
 * `KNOWN_SLUGS` unless `exercises` or `exerciseBundle` say otherwise
 * (`exerciseLibraryLoads` for one that can't load), trusting `clerk`, with a
 * recording reporter and Sentry user. `servicesFor` records the User id each
 * facade was built for.
 */
export const testApp = (
  options: {
    /** Explicitly `undefined` for an API without CLERK_JWT_KEY. */
    clerkJwtKey?: string;
    /** Where Creator codes are kept; by default one that fails the request if asked. */
    creatorCodeStore?: CreatorCodeStore;
    /** Who Creator codes belong to; by default one that fails the request if asked. */
    creatorCodes?: CreatorCodes;
    /** The new Library's bundle (ADR 0022); `exerciseBundleOf(exercises)` by default. */
    exerciseBundle?: LibraryBundle;
    /** How the new Library's loads go (ADR 0022); every one succeeds by default. */
    exerciseLibraryLoads?: ExerciseLibraryLoads;
    /** The new Library's Exercises; `KNOWN_SLUGS` by default. */
    exercises?: TestExercise[];
    /** Counts requests; by default one no test reaches (in memory, unlimited in practice). */
    rateLimiter?: RateLimiter;
    services?: UserServices | null;
  } = {}
) => {
  const clerkJwtKey =
    "clerkJwtKey" in options ? options.clerkJwtKey : clerk.jwtKey;

  const services =
    options.services === undefined ? fakeServices({}) : options.services;

  const reported: unknown[] = [];
  const identified: string[] = [];
  const servicesFor: string[] = [];

  const reportError = (error: unknown) => {
    reported.push(error);

    return Promise.resolve();
  };

  const exerciseLibrary = testExerciseLibrary({
    bundle:
      options.exerciseBundle ??
      exerciseBundleOf(
        options.exercises ?? KNOWN_SLUGS.map((slug) => libraryExercise(slug))
      ),
    loading: options.exerciseLibraryLoads,
    reportError,
  });

  const deps: AppDeps = {
    clerkJwtKey,
    creatorCodeStore: options.creatorCodeStore ?? {
      read: unfaked("Creator code store"),
      write: unfaked("Creator code store"),
    },
    creatorCodes: options.creatorCodes ?? {
      claimCode: unfaked("Creator codes"),
      findClaimedCode: unfaked("Creator codes"),
      findCreator: unfaked("Creator codes"),
    },
    createServices: (userId) => {
      servicesFor.push(userId);

      return services;
    },
    exerciseLibrary: exerciseLibrary.library,
    identifyUser: (userId) => {
      identified.push(userId);
    },
    rateLimiter:
      options.rateLimiter ??
      memoryRateLimiter({ limit: Number.MAX_SAFE_INTEGER, windowMs: 60_000 }),
    reportError,
  };

  return {
    app: createApp(deps),
    exerciseLibrary,
    identified,
    reported,
    servicesFor,
  };
};
