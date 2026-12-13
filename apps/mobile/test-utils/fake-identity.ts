/**
 * The fake Public API's User and the bearer it accepts for them, in a module
 * of their own: the fake Clerk User (`fake-clerk.ts`) and the signed-in User
 * (`signed-in-user.ts`) need only these two, and the capture build bundles
 * those two onto the device (`capture/`), where the fake Public API itself,
 * with its Node-only Library, must never go.
 */
export const FAKE_SESSION_TOKEN = "test-session-token";
export const FAKE_USER_ID = "user_test";
