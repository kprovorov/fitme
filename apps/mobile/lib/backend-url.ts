import { getBundleOrigin } from "expo/internal/bundle-origin";

const TRAILING_SLASH = /\/$/u;

/**
 * A backend's base URL from its `EXPO_PUBLIC_*` value, without a trailing
 * slash; empty when unset.
 *
 * A value that is a path (`/__backend/api`) names a backend Metro proxies
 * (`metro/backend-proxy.mjs`): it's resolved against the origin the bundle was
 * served from, which is the tunnel's when the app runs on a cloud simulator,
 * so the app reaches this machine's backends through the tunnel that serves
 * its JS. A build whose bundle isn't served over HTTP (a release build) has no
 * such origin, and a path then reads as unset.
 *
 * @param value The variable's value.
 * @returns The base URL, or `""`.
 */
export const resolveBackendUrl = (value: string | undefined): string => {
  const url = (value ?? "").trim().replace(TRAILING_SLASH, "");

  if (!url.startsWith("/")) {
    return url;
  }

  const origin = getBundleOrigin();

  return origin ? `${origin}${url}` : "";
};
