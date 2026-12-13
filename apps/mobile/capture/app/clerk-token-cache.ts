/**
 * `@clerk/expo/token-cache` in the capture build (`metro/capture.mjs`): the
 * fake Clerk User needs no token cache, so nothing reads or writes the
 * keychain.
 */
export const tokenCache = {
  getToken: (_key: string): Promise<string | null> => Promise.resolve(null),
  saveToken: (_key: string, _token: string): Promise<void> => Promise.resolve(),
};
