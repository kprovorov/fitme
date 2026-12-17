// Prints the PEM public keys of a Clerk instance, the value of the
// CLERK_JWT_KEY that apps/api and apps/arnold verify session tokens with.
// Reads the instance's public JWKS, so it needs no credentials.
//
// Usage: clerk-jwt-key [frontend-api-domain]
// The domain defaults to the development instance; pass clerk.fitmeproject.com
// for production.
//
// Each key is printed on one line, and several keys are joined with commas,
// the form @clerk/backend reads a pinned CLERK_JWT_KEY in. An instance lists
// more than one key while its signing key is being switched (RSA-2048 to
// RSA-3072): both must be pinned until the old key is revoked, or tokens
// signed with the other one are refused.

import { createPublicKey } from "node:crypto";

// The development instance's Frontend API (public: it's in its publishable
// key). The E2E Users and every local and preview Clerk session live on it.
const DEVELOPMENT_DOMAIN = "fitting-rattler-3649.clerk.accounts.dev";

const pemOf = (key: unknown, domain: string): string => {
  if (!(key instanceof Object)) {
    throw new TypeError(`Expected a key object in the JWKS of ${domain}`);
  }

  return (
    createPublicKey({
      format: "jwk",
      key: Object.fromEntries(Object.entries(key)),
    })
      .export({ format: "pem", type: "spki" })
      .toString()
      // One line, so it survives env files and Infisical; Clerk strips the
      // line breaks before parsing the key anyway.
      .replaceAll("\n", "")
  );
};

const main = async () => {
  const domain = process.argv[2] ?? DEVELOPMENT_DOMAIN;
  const response = await fetch(`https://${domain}/.well-known/jwks.json`);

  if (!response.ok) {
    throw new Error(
      `Fetching the JWKS of ${domain} failed with ${response.status}`
    );
  }

  const jwks: unknown = await response.json();

  if (
    !(jwks instanceof Object) ||
    !("keys" in jwks) ||
    !Array.isArray(jwks.keys) ||
    jwks.keys.length === 0
  ) {
    throw new Error(`Expected at least one key in the JWKS of ${domain}`);
  }

  const keys: unknown[] = jwks.keys;

  console.log(keys.map((key) => pemOf(key, domain)).join(","));
};

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
