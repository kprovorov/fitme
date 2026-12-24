/**
 * Signing up, and in, on the fake Clerk User (`fake-clerk.ts`): the sign-up
 * attempt `@clerk/expo`'s `useSignUp` answers (the signal API Sign Up and the
 * emailed code screen use), the sign-in attempt for `useSignIn` (Log In's
 * email and password; idle for the code screen), the legacy attempts `@clerk/expo/legacy` answers (native sign-in
 * compares them before and after), and Apple's and Google's native sign-in.
 * A test file stands the modules in with it:
 *
 * ```ts
 * jest.mock("@clerk/expo", () => ({
 *   ...jest.requireActual<typeof import("~/test-utils/fake-clerk")>(
 *     "~/test-utils/fake-clerk"
 *   ).clerkModule,
 *   ...jest.requireActual<typeof import("~/test-utils/fake-sign-up")>(
 *     "~/test-utils/fake-sign-up"
 *   ).signUpHooks,
 * }));
 * jest.mock("@clerk/expo/legacy", () => … .legacyModule);
 * jest.mock("@clerk/expo/apple", () => … .appleModule);
 * jest.mock("@clerk/expo/google", () => … .googleModule);
 * ```
 *
 * A finished sign-up (an emailed code verified and finalized, or Apple or
 * Google activating their session) makes the fake Clerk User the new account
 * (`fakeClerk.setUser`, as `FAKE_USER_ID`, so the fake Public API serves it)
 * and signs it in (`signInAs`). Sign Up refuses an email the fake User
 * already has (`form_identifier_exists`, as Clerk does), and the code screen
 * a code that isn't `FAKE_VERIFICATION_CODE`. Log In signs into the fake
 * User's account with one of its emails and `FAKE_PASSWORD`, and refuses
 * anything else as Clerk does.
 *
 * `fakeSignUp.nextSocial(provider, outcome)` sets how the next Apple or
 * Google sign-in ends: a new account (the default), the User backing out
 * (`cancel`), a Clerk or network failure, or a new account that still needs
 * its email verified with a code (`email-code`). `calls` lists what the
 * screens asked, in order. `after-each.ts` resets it.
 *
 * Only the members the app uses are implemented: a new one is missing rather
 * than a silent no-op, so a new call site fails its test.
 */
import { useSyncExternalStore } from "react";

import {
  ClerkAPIResponseError,
  FAKE_PASSWORD,
  FAKE_VERIFICATION_CODE,
  fakeClerk,
} from "~/test-utils/fake-clerk";
import type { ClerkFailure, FakeProvider } from "~/test-utils/fake-clerk";
import { FAKE_USER_ID } from "~/test-utils/fake-identity";
import { signInAs } from "~/test-utils/signed-in-user";

/** How the next Apple or Google sign-in ends. */
export type SocialOutcome =
  | "cancel"
  | "email-code"
  | "sign-up"
  | { readonly failure: ClerkFailure };

/** What a screen asked of the fake, in order. */
export type SignUpCall =
  | { readonly method: "apple" | "google" }
  | { readonly method: "finalize" }
  | { readonly method: "reset" }
  | { readonly method: "sendEmailCode" }
  | {
      readonly method: "signInWithPassword";
      readonly params: { readonly emailAddress: string };
    }
  | {
      readonly method: "signUpWithPassword";
      readonly params: { readonly emailAddress: string };
    }
  | { readonly method: "verifyEmailCode" };

/** The email each provider signs a new account up with. */
export const SOCIAL_EMAILS: Record<FakeProvider, string> = {
  apple: "tony@privaterelay.appleid.com",
  google: "tony@gmail.com",
};

/** The native flows' codes for a User backing out, as each SDK throws it. */
const CANCEL_CODES: Record<FakeProvider, string> = {
  apple: "ERR_REQUEST_CANCELED",
  google: "SIGN_IN_CANCELLED",
};

interface Attempt {
  readonly emailAddress: string;
  readonly firstName: string | null;
  readonly id: string;
  readonly lastName: string | null;
  readonly status: "complete" | "missing_requirements";
}

let attempt: Attempt | null = null;
let calls: SignUpCall[] = [];
let outcomes = new Map<FakeProvider, SocialOutcome[]>();
let nextId = 0;
let version = 0;
const listeners = new Set<() => void>();

const changed = () => {
  version += 1;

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

const newId = (prefix: string) => {
  nextId += 1;

  return `${prefix}_fake${nextId}`;
};

const setAttempt = (next: Attempt | null) => {
  attempt = next;
  changed();
};

/** The new account: the fake Clerk User, signed in. */
const createAccount = ({
  emailAddress,
  firstName,
  lastName,
}: Pick<Attempt, "emailAddress" | "firstName" | "lastName">) => {
  fakeClerk.setUser({
    emailAddresses: [emailAddress],
    firstName,
    id: FAKE_USER_ID,
    lastName,
  });
  signInAs(FAKE_USER_ID);
};

/** Whether an account already has this email: the fake User's. */
const isTaken = (emailAddress: string) =>
  fakeClerk.emailAddresses.includes(emailAddress.toLowerCase());

const failureError = (failure: ClerkFailure) =>
  failure === "network"
    ? new TypeError("Network request failed")
    : new ClerkAPIResponseError(failure);

const record = async (call: SignUpCall) => {
  calls.push(call);
  // The request goes out before Clerk answers.
  await Promise.resolve();
};

/**
 * The signal API's sign-up attempt: a new object whenever it changes, so a
 * render reads it afresh, whose fields read the attempt live, as Clerk's
 * resource does after each of its own calls.
 */
const signUpResource = () => ({
  get emailAddress() {
    return attempt?.emailAddress ?? null;
  },
  finalize: async () => {
    await record({ method: "finalize" });

    if (attempt?.status !== "complete") {
      throw new Error("Sign-up finalized before it was complete.");
    }

    createAccount(attempt);

    return { error: null };
  },
  get id() {
    return attempt?.id;
  },
  password: async (params: {
    readonly emailAddress: string;
    readonly firstName?: string;
    readonly lastName?: string;
    readonly password: string;
  }) => {
    await record({
      method: "signUpWithPassword",
      params: { emailAddress: params.emailAddress },
    });

    if (isTaken(params.emailAddress)) {
      return {
        error: new ClerkAPIResponseError({
          code: "form_identifier_exists",
          longMessage: "That email address is taken. Please try another.",
          paramName: "email_address",
        }),
      };
    }

    setAttempt({
      emailAddress: params.emailAddress,
      firstName: params.firstName ?? null,
      id: newId("sua"),
      lastName: params.lastName ?? null,
      status: "missing_requirements",
    });

    return { error: null };
  },
  reset: async () => {
    await record({ method: "reset" });
    setAttempt(null);

    return { error: null };
  },
  get status() {
    return attempt?.status ?? null;
  },
  get unverifiedFields() {
    return attempt?.status === "missing_requirements" ? ["email_address"] : [];
  },
  verifications: {
    sendEmailCode: async () => {
      await record({ method: "sendEmailCode" });

      return { error: null };
    },
    verifyEmailCode: async ({ code }: { readonly code: string }) => {
      await record({ method: "verifyEmailCode" });

      if (!attempt) {
        throw new Error("No sign-up to verify.");
      }

      if (code !== FAKE_VERIFICATION_CODE) {
        return {
          error: new ClerkAPIResponseError({
            code: "form_code_incorrect",
            longMessage: "Incorrect code",
            paramName: "code",
          }),
        };
      }

      setAttempt({ ...attempt, status: "complete" });

      return { error: null };
    },
  },
});

let signUpSnapshot: {
  readonly signUp: ReturnType<typeof signUpResource>;
  readonly version: number;
} | null = null;

const getSignUp = () => {
  if (signUpSnapshot?.version !== version) {
    signUpSnapshot = { signUp: signUpResource(), version };
  }

  return signUpSnapshot;
};

let hasSignedInWithPassword = false;

/**
 * The signal API's sign-in attempt: idle for the code screen, which reads it
 * and finds nothing, until Log In's email and password complete it.
 */
const signInResource = {
  finalize: async () => {
    await record({ method: "finalize" });

    if (!hasSignedInWithPassword) {
      throw new Error("Sign-in finalized before it was complete.");
    }

    hasSignedInWithPassword = false;
    signInAs(FAKE_USER_ID);

    return { error: null };
  },
  id: undefined,
  identifier: null,
  password: async (params: {
    readonly emailAddress: string;
    readonly password: string;
  }) => {
    await record({
      method: "signInWithPassword",
      params: { emailAddress: params.emailAddress },
    });

    if (!isTaken(params.emailAddress) || params.password !== FAKE_PASSWORD) {
      return {
        error: new ClerkAPIResponseError({
          code: "form_password_incorrect",
          longMessage: "Password is incorrect. Try again.",
          paramName: "password",
        }),
      };
    }

    hasSignedInWithPassword = true;

    return { error: null };
  },
  get status() {
    return hasSignedInWithPassword ? "complete" : null;
  },
  supportedFirstFactors: [],
  supportedSecondFactors: [],
};

const useSignUp = () => useSyncExternalStore(subscribe, getSignUp, getSignUp);

const useSignIn = () => ({ signIn: signInResource });

/** The members to spread into `@clerk/expo`'s stand-in. */
export const signUpHooks = { useSignIn, useSignUp };

/** The legacy attempts, as native sign-in reads them before it starts. */
const legacySignUp = () => ({
  id: attempt?.id,
  status: attempt?.status ?? null,
  verifications: { externalAccount: { status: null } },
});

const legacySignIn = {
  firstFactorVerification: { status: null },
  id: undefined,
  status: null,
};

const getVersion = () => version;

export const legacyModule = {
  useSignIn: () => ({ signIn: legacySignIn }),
  useSignUp: () => {
    useSyncExternalStore(subscribe, getVersion, getVersion);

    return { signUp: legacySignUp() };
  },
};

/** Apple's or Google's native sign-in, ending as the test set it to. */
const startSocial = async (provider: FakeProvider) => {
  await record({ method: provider });
  const outcome = outcomes.get(provider)?.shift() ?? "sign-up";

  if (outcome === "cancel") {
    throw Object.assign(new Error("The user canceled."), {
      code: CANCEL_CODES[provider],
    });
  }

  if (typeof outcome === "object") {
    throw failureError(outcome.failure);
  }

  const emailAddress = SOCIAL_EMAILS[provider];
  const account = { emailAddress, firstName: "Tony", lastName: "Stark" };
  const id = newId("sua");

  if (outcome === "email-code") {
    // Clerk created the account but wants its email confirmed first: the
    // signal API's attempt is the same one, waiting for its code.
    setAttempt({ ...account, id, status: "missing_requirements" });

    return {
      createdSessionId: null,
      signUp: {
        emailAddress,
        id,
        missingFields: [],
        prepareEmailAddressVerification: () =>
          record({ method: "sendEmailCode" }),
        status: "missing_requirements",
        unverifiedFields: ["email_address"],
        verifications: { externalAccount: { status: "verified" } },
      },
    };
  }

  const session = newId("sess");

  return {
    createdSessionId: session,
    setActive: async () => {
      await Promise.resolve();
      createAccount(account);
    },
    signUp: {
      createdSessionId: session,
      id,
      status: "complete",
      verifications: { externalAccount: { status: "verified" } },
    },
  };
};

export const appleModule = {
  useSignInWithApple: () => ({
    startAppleAuthenticationFlow: () => startSocial("apple"),
  }),
};

export const googleModule = {
  useSignInWithGoogle: () => ({
    startGoogleAuthenticationFlow: () => startSocial("google"),
  }),
};

export const fakeSignUp = {
  /** What the screens asked, in order. */
  get calls(): readonly SignUpCall[] {
    return calls;
  },
  /** Sets how the next sign-in with `provider` ends (a new account if not). */
  nextSocial: (provider: FakeProvider, outcome: SocialOutcome) => {
    outcomes.set(provider, [...(outcomes.get(provider) ?? []), outcome]);
  },
  reset: () => {
    attempt = null;
    hasSignedInWithPassword = false;
    calls = [];
    outcomes = new Map();
    signUpSnapshot = null;
    changed();
  },
};
