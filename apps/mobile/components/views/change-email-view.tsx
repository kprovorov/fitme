import { isClerkAPIResponseError, useUser } from "@clerk/expo";
import { usePreventRemove, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { z } from "zod";

import { AuthHeader } from "~/components/auth/auth-header";
import { AuthScreen } from "~/components/auth/auth-screen";
import { getAuthErrorMessage } from "~/components/auth/error";
import { Button } from "~/components/ui/button";
import { ErrorMessage } from "~/components/ui/error-message";
import { Input } from "~/components/ui/input";
import { ACCOUNT_SECURITY_ROUTE, useEmailSwap } from "~/hooks/email-swap";
import type { SwapResult } from "~/hooks/email-swap";
import { useReverifiedCall } from "~/hooks/reverification";
import { dropUnusedEmailAddress } from "~/lib/email-addresses";
import type { AccountAddress } from "~/lib/email-addresses";
import { showToast } from "~/lib/toast";

/** Clerk's answer for an address another account (or this one) already has. */
const EMAIL_IN_USE_CODES = new Set([
  "form_identifier_exists",
  "form_email_address_exists",
]);

const emailSchema = z.email();

/** Where a failure shows: under the field, or above Send Code. */
type Failure =
  | { readonly field: string; readonly kind: "field" }
  | { readonly kind: "form"; readonly message: string };

const isEmailInUse = (error: unknown) =>
  isClerkAPIResponseError(error) &&
  error.errors.some(({ code }) => EMAIL_IN_USE_CODES.has(code));

/** What sending the code ended in. */
type CodeRequest =
  | { readonly error: unknown; readonly status: "failed" }
  | { readonly id: string; readonly status: "sent" }
  | { readonly status: "cancelled" | "in-use" };

/**
 * Adds the address (`add`, through "Confirm it's you") and emails it a code.
 * When the code never goes out, the address doesn't stay on the account.
 */
const requestCode = async (
  add: () => Promise<
    | { readonly status: "cancelled" }
    | { readonly status: "done"; readonly value: AccountAddress | undefined }
  >
): Promise<CodeRequest> => {
  let added: AccountAddress | undefined;

  try {
    const result = await add();

    if (result.status === "cancelled") {
      return { status: "cancelled" };
    }

    added = result.value;
  } catch (error) {
    return isEmailInUse(error)
      ? { status: "in-use" }
      : { error, status: "failed" };
  }

  if (!added) {
    return {
      error: new Error("No signed-in User to change the email of"),
      status: "failed",
    };
  }

  try {
    await added.prepareVerification({ strategy: "email_code" });

    return { id: added.id, status: "sent" };
  } catch (error) {
    await added.destroy().catch(() => null);

    return { error, status: "failed" };
  }
};

/**
 * Change Email (Figma 1479:6659), from Account & Security: the new address.
 * Send Code adds it to the User's Clerk account, through "Confirm it's
 * you" when Clerk says the session is too old, emails it a code and opens
 * the shared code screen (`purpose=change-email`), which makes it primary
 * once verified. An address already taken shows "Email in use" under the
 * field; an address the User added before and never verified is used again
 * rather than added twice. One already verified on the account (the old
 * address, kept because it's linked to Apple or Google) needs no code: it
 * becomes primary again right here. Open to every User, Apple-only ones included.
 */
const ChangeEmailView = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const { user } = useUser();
  const [email, setEmail] = useState("");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [sending, setSending] = useState(false);
  const swap = useEmailSwap();
  // Changing to an address already verified holds the form: what it leaves
  // behind is only known here. `busy` also covers taking that off on the way
  // out, so neither runs twice.
  const [changing, setChanging] = useState(false);
  const busy = useRef(false);
  // Whether the form is still on screen: a code asked for by a form the
  // User has left opens nothing.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  const addEmail = useReverifiedCall(
    async (address: string): Promise<AccountAddress | undefined> =>
      await user?.createEmailAddress({ email: address })
  );

  const changeEmail = useCallback((value: string) => {
    setEmail(value);
    setFailure(null);
  }, []);

  /** The address to send the code to: one added before, or a new one. */
  const addressFor = useCallback(
    async (address: string) => {
      const unverified = user?.emailAddresses.find(
        (item) =>
          item.emailAddress.toLowerCase() === address.toLowerCase() &&
          item.verification.status !== "verified"
      );

      if (unverified) {
        return { status: "done" as const, value: unverified };
      }

      return await addEmail(address);
    },
    [addEmail, user]
  );

  const { hasLeftover, leave, swapTo } = swap;

  // Once the form has changed the email, the old address goes before the
  // User does, as on the code screen; until then it stays put.
  const disablePrevention = usePreventRemove(
    changing || hasLeftover,
    ({ repeat }) => {
      void (async () => {
        if (busy.current) {
          return;
        }

        busy.current = true;
        const stays = await leave();
        busy.current = false;

        if (!stays) {
          repeat();
        }
      })();
    }
  );

  /** Makes an address already verified on the account the primary one. */
  const changeTo = useCallback(
    async (address: AccountAddress) => {
      if (busy.current) {
        return;
      }

      busy.current = true;
      setChanging(true);
      setFailure(null);
      let result: SwapResult | null = null;

      try {
        result = await swapTo(address);
      } catch (error) {
        setFailure({ kind: "form", message: getAuthErrorMessage(error) });
      }

      busy.current = false;

      if (!mounted.current) {
        return;
      }

      setChanging(false);

      if (result?.status === "changed") {
        showToast(result.message);
        disablePrevention();
        router.dismissTo(ACCOUNT_SECURITY_ROUTE);
      } else if (result?.status === "unfinished") {
        setFailure({ kind: "form", message: result.message });
      }
    },
    [disablePrevention, router, swapTo]
  );

  const sendCode = useCallback(async () => {
    const address = email.trim();

    if (!emailSchema.safeParse(address).success) {
      setFailure({
        field: t("changeEmail.errors.invalidEmail"),
        kind: "field",
      });

      return;
    }

    const own = user?.emailAddresses.find(
      (item) => item.emailAddress.toLowerCase() === address.toLowerCase()
    );

    // Already primary, unless it became so here and the old one is still
    // to go: sending again finishes that.
    if (own && own.id === user?.primaryEmailAddressId && !hasLeftover) {
      setFailure({ field: t("changeEmail.errors.sameEmail"), kind: "field" });

      return;
    }

    if (own?.verification.status === "verified") {
      await changeTo(own);

      return;
    }

    setSending(true);
    setFailure(null);
    const outcome = await requestCode(() => addressFor(address));

    if (!mounted.current) {
      if (outcome.status === "sent") {
        await dropUnusedEmailAddress(outcome.id);
      }

      return;
    }

    setSending(false);

    if (outcome.status === "sent") {
      router.push({
        params: { emailAddressId: outcome.id, purpose: "change-email" },
        pathname: "/change-email/verify-code",
      });
    } else if (outcome.status === "in-use") {
      setFailure({ field: t("changeEmail.errors.emailInUse"), kind: "field" });
    } else if (outcome.status === "failed") {
      setFailure({ kind: "form", message: getAuthErrorMessage(outcome.error) });
    }
  }, [addressFor, changeTo, email, hasLeftover, router, t, user]);

  const submit = useCallback(() => {
    void sendCode();
  }, [sendCode]);

  const pending = sending || changing;

  return (
    <AuthScreen
      action={
        <View className="gap-xs">
          {failure?.kind === "form" ? (
            <ErrorMessage testID="change-email-error">
              {failure.message}
            </ErrorMessage>
          ) : null}
          <Button
            accessibilityLabel={t(
              pending ? "changeEmail.sending" : "changeEmail.submit"
            )}
            disabled={pending || email.trim() === ""}
            isLoading={pending}
            label={t("changeEmail.submit")}
            onPress={submit}
            size="lg"
            testID="change-email-button"
          />
        </View>
      }
      spacing="lg"
    >
      <AuthHeader
        description={t("changeEmail.description", {
          email: user?.primaryEmailAddress?.emailAddress ?? "",
        })}
        mark={false}
        title={t("changeEmail.heading")}
      />
      <Input
        accessibilityLabel={t("changeEmail.new")}
        autoCapitalize="none"
        autoComplete="email"
        autoCorrect={false}
        editable={!(pending || hasLeftover)}
        error={failure?.kind === "field" ? failure.field : undefined}
        keyboardType="email-address"
        onChangeText={changeEmail}
        onSubmitEditing={submit}
        placeholder={t("changeEmail.new")}
        returnKeyType="send"
        spellCheck={false}
        testID="change-email-input"
        textContentType="emailAddress"
        value={email}
      />
    </AuthScreen>
  );
};

export default ChangeEmailView;
