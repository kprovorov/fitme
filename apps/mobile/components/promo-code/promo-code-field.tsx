import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { SymbolImage } from "~/components/symbol-image";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Text } from "~/components/ui/text";
import type { PromoCodeForm } from "~/hooks/promo-code";

/** The accepted code, as the card in place of the field (Figma's Code Applied). */
const AppliedCode = ({ code }: { code: string }) => {
  const { t } = useTranslation();

  return (
    <View
      accessibilityLabel={t("promoCode.spoken.appliedCode", { code })}
      accessible
      className="border-continuous border-primary bg-card gap-xs px-sm py-xs flex-row items-center rounded-lg border"
      testID="promo-code-applied"
    >
      <SymbolImage
        className="text-title-3 text-primary shrink-0"
        name="checkmark.circle.fill"
      />
      <View className="shrink">
        <Text className="text-caption-1 text-muted-foreground">
          {t("promoCode.label")}
        </Text>
        <Text className="text-mono-body-semibold text-foreground">{code}</Text>
      </View>
    </View>
  );
};

/**
 * The promo code field, with its refusal under it, or once a code is
 * accepted the card showing it: onboarding's step and the Subscription
 * screen's sheet alike (the iOS Figma file's "Promo Code" sections). The new
 * onboarding's sheet shows an accepted code its own way.
 */
export const PromoCodeField = ({ form }: { form: PromoCodeForm }) => {
  const { t } = useTranslation();

  if (form.accepted) {
    return <AppliedCode code={form.accepted.creatorCode.code} />;
  }

  return (
    <Input
      accessibilityLabel={t("promoCode.label")}
      autoCapitalize="characters"
      autoComplete="off"
      autoCorrect={false}
      editable={!form.isChecking}
      error={form.refusalMessage}
      onChangeText={form.handleChangeText}
      onSubmitEditing={form.handleApply}
      placeholder={t("promoCode.placeholder")}
      returnKeyType="go"
      spellCheck={false}
      testID="promo-code-input"
      textContentType="none"
      value={form.text}
    />
  );
};

/** Apply, spoken as "Checking your code" while the code is checked. */
export const ApplyButton = ({ form }: { form: PromoCodeForm }) => {
  const { t } = useTranslation();

  return (
    <Button
      accessibilityLabel={
        form.isChecking ? t("promoCode.spoken.checking") : undefined
      }
      disabled={!form.canApply}
      isLoading={form.isChecking}
      label={t("promoCode.apply")}
      loadingLabel={t("promoCode.apply")}
      onPress={form.handleApply}
      size="lg"
      testID="promo-code-apply"
    />
  );
};
