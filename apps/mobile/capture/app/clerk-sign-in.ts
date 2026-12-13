/**
 * `@clerk/expo/apple`, `@clerk/expo/google` and `@clerk/expo/legacy` in the
 * capture build (`metro/capture.mjs`): the sign-in hooks of the auth screens,
 * which no Scene opens, since the simulated User is signed in already.
 */
import { unavailable } from "./unavailable";

export const useSignIn = unavailable("useSignIn");
export const useSignInWithApple = unavailable("useSignInWithApple");
export const useSignInWithGoogle = unavailable("useSignInWithGoogle");
export const useSignUp = unavailable("useSignUp");
