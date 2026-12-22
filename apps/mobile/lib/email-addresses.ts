import { captureException } from "@sentry/react-native";

import { getClerk, isClerkNetworkFailure } from "~/lib/clerk";
import { PROVIDER_NAMES } from "~/lib/sign-in-providers";

/** Where a changed email takes the User back to. */
export const ACCOUNT_SECURITY_ROUTE = "/account-security";

/** One of the User's email addresses, as Clerk's User holds it. */
export type AccountAddress = NonNullable<
  ReturnType<typeof getClerk>["user"]
>["emailAddresses"][number];

/**
 * Whether the address belongs to a connected account (Apple, Google): Clerk
 * refuses to delete it for as long as that account stays connected.
 */
export const isLinkedAddress = ({ linkedTo }: AccountAddress): boolean =>
  linkedTo.length > 0;

/**
 * The providers an address is linked to, by name (`Apple`, `Google`). Clerk
 * names a link by its strategy (`oauth_google`); one of no provider the app
 * knows names them all.
 */
export const linkedProviderNames = ({ linkedTo }: AccountAddress): string => {
  const providers = Object.entries(PROVIDER_NAMES);

  const linked = providers.filter(([provider]) =>
    linkedTo.some(({ type }) => type.endsWith(provider))
  );

  return (linked.length > 0 ? linked : providers)
    .map(([, name]) => name)
    .join(" / ");
};

/**
 * Takes an email address the User added for Change Email but never made
 * primary back off their account: one they left before verifying, or one
 * whose code was asked for by a form they had already left. The primary
 * address is never touched, nor one linked to a connected account, which
 * Clerk wouldn't delete. A failure is reported, not shown: the User has
 * already left, so there's no Screen to ask "Confirm it's you" on.
 */
export const dropUnusedEmailAddress = async (
  emailAddressId: string
): Promise<void> => {
  const { user } = getClerk();
  const address = user?.emailAddresses.find(({ id }) => id === emailAddressId);

  if (
    !(user && address) ||
    user.primaryEmailAddressId === emailAddressId ||
    isLinkedAddress(address)
  ) {
    return;
  }

  try {
    await address.destroy();
  } catch (error) {
    if (!isClerkNetworkFailure(error)) {
      captureException(error);
    }
  }
};
