import { useUser } from "@clerk/expo";
import { captureException } from "@sentry/react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useReverifiedCall } from "~/hooks/reverification";
import { getClerk, isClerkNetworkFailure } from "~/lib/clerk";
import { isLinkedAddress, linkedProviderNames } from "~/lib/email-addresses";
import type { AccountAddress } from "~/lib/email-addresses";
import { showToast } from "~/lib/toast";

/** Where a changed email takes the User back to. */
export const ACCOUNT_SECURITY_ROUTE = "/account-security";

/**
 * What taking an address off the account ended in. `kept`: it's linked to
 * Apple or Google, and Clerk deletes no such address while they're
 * connected, so it stays, now or on any other try.
 */
type Removal =
  | { readonly address: AccountAddress; readonly status: "kept" }
  | { readonly status: "cancelled" | "removed" };

/** What making an address the primary one ended in. */
export type SwapResult =
  /** Done: what to tell the User. */
  | { readonly message: string; readonly status: "changed" }
  /** The User cancelled "Confirm it's you"; trying again carries on. */
  | { readonly status: "cancelled" }
  /** Primary, but the old address couldn't be taken off: try again. */
  | { readonly message: string; readonly status: "unfinished" };

const findAddress = (id: string | null): AccountAddress | undefined =>
  getClerk().user?.emailAddresses.find((address) => address.id === id);

/** Reports a failure, unless it's only the User's connection. */
const report = (error: unknown) => {
  if (!isClerkNetworkFailure(error)) {
    captureException(error);
  }
};

/**
 * Changing which of the User's verified addresses is primary, shared by
 * Change Email's form and its code screen: the new one takes over and the
 * old one is destroyed, so reset codes never go to an address the User has
 * left. An old address linked to Apple or Google is the exception: Clerk
 * refuses to delete it while they're connected, so it's kept and the change
 * is done all the same. Each Clerk call runs through "Confirm it's you" when
 * Clerk asks.
 */
export const useEmailSwap = () => {
  const { user } = useUser();
  const { t } = useTranslation();
  // The address the User is leaving, kept across a retry: once the swap
  // lands, it's no longer the primary one.
  const [previousId, setPreviousId] = useState<string | null>(null);

  const destroy = useReverifiedCall(
    async (address: AccountAddress) => await address.destroy()
  );

  const makePrimary = useReverifiedCall(
    async (id: string) => await user?.update({ primaryEmailAddressId: id })
  );

  /** Takes an address off the account; rejects when Clerk's call fails. */
  const removeAddress = async (address: AccountAddress): Promise<Removal> => {
    if (isLinkedAddress(address)) {
      return { address, status: "kept" };
    }

    try {
      const { status } = await destroy(address);

      return { status: status === "cancelled" ? "cancelled" : "removed" };
    } catch (error) {
      if (!isClerkNetworkFailure(error)) {
        // Refused: the app's copy of the User may predate the link. A failed
        // reload leaves the refusal itself to answer for.
        await getClerk()
          .user?.reload()
          .catch(() => null);
        const current = findAddress(address.id);

        if (current && isLinkedAddress(current)) {
          return { address: current, status: "kept" };
        }
      }

      throw error;
    }
  };

  /** What the User is told once the change is done. */
  const changedMessage = (email: string, kept?: AccountAddress) =>
    kept
      ? t("changeEmail.successLinked", {
          email,
          oldEmail: kept.emailAddress,
          provider: linkedProviderNames(kept),
        })
      : t("changeEmail.success", { email });

  /** The address a swap that landed has yet to take off the account. */
  const leftoverIn = (account: typeof user) =>
    account && account.primaryEmailAddressId !== previousId
      ? account.emailAddresses.find(
          (address) => address.id === previousId && !isLinkedAddress(address)
        )
      : undefined;

  /**
   * Takes off what a landed swap left behind, if anything; rejects when
   * that fails. An address that turns out to be linked is kept, and the
   * User told so.
   */
  const removeLeftover = async (): Promise<"cancelled" | "done"> => {
    // As Clerk has the account now: a render can lag a removal just landed.
    const account = getClerk().user;
    const leftover = leftoverIn(account);

    if (!leftover) {
      return "done";
    }

    const email = account?.primaryEmailAddress?.emailAddress ?? "";

    const removal = await removeAddress(leftover);

    if (removal.status === "kept") {
      showToast(changedMessage(email, removal.address));
    }

    return removal.status === "cancelled" ? "cancelled" : "done";
  };

  return {
    /** Whether leaving now would leave the old address behind. */
    hasLeftover: leftoverIn(user) !== undefined,
    /**
     * `removeLeftover` for a User on their way out; answers whether they
     * stay. The old address must go before they do: once the Screen is gone,
     * nothing knows it's left over, and it could still get a reset code. So
     * a failure keeps them here, told why, to try again.
     */
    leave: async (): Promise<boolean> => {
      try {
        return (await removeLeftover()) === "cancelled";
      } catch (error) {
        report(error);
        showToast(t("changeEmail.errors.failed"));

        return true;
      }
    },
    removeAddress,
    removeLeftover,
    /**
     * Makes a verified address the primary one, then takes the old one off.
     * Once swapped, calling it again only finishes the removal. Rejects
     * when the swap itself fails.
     */
    swapTo: async ({
      emailAddress,
      id,
    }: Pick<AccountAddress, "emailAddress" | "id">): Promise<SwapResult> => {
      const primaryId = getClerk().user?.primaryEmailAddressId ?? null;
      const leavingId = primaryId === id ? previousId : primaryId;
      setPreviousId(leavingId);

      if (primaryId !== id) {
        const swapped = await makePrimary(id);

        if (swapped.status === "cancelled") {
          return { status: "cancelled" };
        }
      }

      // The change isn't done until the old address is gone or known to be
      // linked: until then nothing is reported done.
      const leaving = findAddress(leavingId);

      if (!leaving) {
        return { message: changedMessage(emailAddress), status: "changed" };
      }

      try {
        const removal = await removeAddress(leaving);

        if (removal.status === "cancelled") {
          return { status: "cancelled" };
        }

        return {
          message: changedMessage(
            emailAddress,
            removal.status === "kept" ? removal.address : undefined
          ),
          status: "changed",
        };
      } catch (error) {
        report(error);

        return {
          message: t("changeEmail.errors.failed"),
          status: "unfinished",
        };
      }
    },
  };
};
