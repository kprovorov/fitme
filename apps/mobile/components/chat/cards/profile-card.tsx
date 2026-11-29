import { formatHeight, formatWeight, spokenUnit } from "@fitme/i18n";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import {
  ArnoldCardShell,
  SkeletonBar,
} from "~/components/chat/cards/card-shell";
import type { ArnoldCardState } from "~/components/chat/cards/card-shell";
import {
  PROFILE_CARD,
  isShownProfile,
} from "~/components/chat/cards/profile-card-result";
import type { ArnoldCardProps } from "~/components/chat/cards/types";
import { SymbolImage } from "~/components/symbol-image";
import { Card } from "~/components/ui/card";
import { Text } from "~/components/ui/text";
import type { Profile } from "~/hooks/queries/profiles";
import { useProfileQuery } from "~/hooks/queries/profiles";
import { useChoiceLabels } from "~/lib/choices";
import { useI18n } from "~/lib/i18n";
import { measurementSystemOf } from "~/lib/profile";

/** The skeleton's rows: Age, Height, Weight and Units. */
const SKELETON_ROWS = ["age", "height", "weight", "units"];

/** The skeleton (Figma's `Card / Profile / loading`). */
const ProfileSkeleton = () => (
  <View className="gap-sm">
    <SkeletonBar className="h-4 w-20" />
    {SKELETON_ROWS.map((key) => (
      <View className="flex-row justify-between" key={key}>
        <SkeletonBar className="h-3.5 w-18" />
        <SkeletonBar className="h-3.5 w-16" />
      </View>
    ))}
  </View>
);

/** One of the card's rows: its label, muted, and its value at the end. */
const ProfileRow = ({
  label,
  mono = true,
  value,
}: {
  label: string;
  mono?: boolean;
  value: string;
}) => (
  <View className="gap-xs flex-row items-center justify-between">
    <Text className="text-body text-muted-foreground">{label}</Text>
    <Text className={mono ? "text-mono-body" : "text-body"}>{value}</Text>
  </View>
);

/**
 * The Profile as it is now (Figma's `Card / Profile / shown`): its age,
 * height and weight in the Profile's own units, then its measurement system,
 * one button opening Edit Profile. VoiceOver reads each value with its unit
 * spelled out.
 */
const ProfileCardBody = ({ profile }: { profile: Profile }) => {
  const router = useRouter();
  const { t } = useTranslation();
  const i18n = useI18n();
  const choices = useChoiceLabels();
  const system = measurementSystemOf(profile);
  const isMetric = system === "metric";

  const age = t("profileForm.ageValue", { count: profile.age });
  const height = formatHeight(i18n, profile.height, system);
  const weight = formatWeight(i18n, profile.weight, system);
  const units = choices.measurementSystem(system);

  const spoken = [
    t("profile.title"),
    `${t("profileForm.age")}, ${age}`,
    `${t("profileForm.height")}, ${spokenUnit(
      i18n,
      profile.height,
      isMetric ? "cm" : "in"
    )}`,
    `${t("profileForm.weight")}, ${spokenUnit(
      i18n,
      profile.weight,
      isMetric ? "kg" : "lbs"
    )}`,
    `${t("profile.rows.units")}, ${units}`,
  ].join(", ");

  return (
    <Pressable
      accessibilityHint={t("arnold.cards.profile.editHint")}
      accessibilityLabel={spoken}
      accessibilityRole="button"
      className="active:opacity-80"
      onPress={() => router.push("/edit-profile")}
      // Sentry's touch breadcrumbs would otherwise take the label, which
      // holds the User's age, height and weight.
      sentry-label="arnold-profile-card"
      testID={PROFILE_CARD}
    >
      <Card>
        <View className="gap-sm">
          <View className="gap-xs flex-row items-center">
            <Text className="text-body-emphasized flex-1">
              {t("profile.title")}
            </Text>
            <SymbolImage
              className="text-footnote-emphasized text-muted-foreground"
              name="chevron.right"
            />
          </View>
          <ProfileRow label={t("profileForm.age")} value={age} />
          <ProfileRow label={t("profileForm.height")} value={height} />
          <ProfileRow label={t("profileForm.weight")} value={weight} />
          <ProfileRow
            label={t("profile.rows.units")}
            mono={false}
            value={units}
          />
        </View>
      </Card>
    </Pressable>
  );
};

/**
 * Arnold's Profile card (ADR 0027), drawn from a `show_profile` result: the
 * User's Profile as it is now, read through the app's Profile query, so a
 * weight or measurement system changed since shows as it is, and a Profile
 * that's no longer there says so. Tapping it opens Edit Profile; it has no
 * buttons.
 */
export const ProfileCard = ({ result }: ArnoldCardProps) => {
  const { t } = useTranslation();
  const shown = isShownProfile(result);

  const {
    data: profile,
    error,
    isFetching,
    refetch,
  } = useProfileQuery({ enabled: shown });

  if (!shown) {
    return null;
  }

  const state = ((): ArnoldCardState => {
    if (profile === undefined) {
      return error
        ? {
            error,
            isRetrying: isFetching,
            onRetry: () => {
              void refetch();
            },
            status: "failed",
          }
        : { status: "loading" };
    }

    return profile ? { status: "shown" } : { status: "gone" };
  })();

  return (
    <ArnoldCardShell
      failedTitle={t("arnold.cards.profile.failed")}
      goneMessage={t("arnold.cards.profile.gone")}
      loadingLabel={t("arnold.cards.profile.loading")}
      skeleton={<ProfileSkeleton />}
      state={state}
    >
      {profile ? <ProfileCardBody profile={profile} /> : null}
    </ArnoldCardShell>
  );
};
