/**
 * `@clerk/expo` in the capture build (`metro/capture.mjs`): the fake Clerk
 * User the screen tests run on (`test-utils/fake-clerk.ts`), signed in as the
 * Scene's made-up User (`runtime.tsx` configures it). No Clerk code is in the
 * bundle, so nothing reaches Clerk. Signing in or up isn't in the capture
 * build: those hooks throw, and no Scene opens a screen that calls them.
 */
import { clerkModule } from "~/test-utils/fake-clerk";

import { unavailable } from "./unavailable";

export const {
  ClerkProvider,
  getClerkInstance,
  isClerkAPIResponseError,
  isClerkRuntimeError,
  useAuth,
  useClerk,
  useReverification,
  useUser,
} = clerkModule;

export const useSignIn = unavailable("useSignIn");
export const useSignUp = unavailable("useSignUp");
