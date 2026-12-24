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
import { useStackedLayout } from "~/hooks/stacked-layout";
import { useChoiceLabels } from "~/lib/choices";
import { useI18n } from "~/lib/i18n";
import { measurementSystemOf } from "~/lib/profile";
import { cn } from "~/lib/utils";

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

/**
 * One of the card's rows: its label, muted, and its value at the end, or Not
 * Set, muted as in Edit Profile, while the User hasn't given it. At the
 * accessibility text sizes the value goes under its label, so neither is cut
 * off.
 */
const ProfileRow = ({
  isSet = true,
  label,
  mono = true,
  value,
}: {
  isSet?: boolean;
  label: string;
  mono?: boolean;
  value: string;
}) => {
  const stacked = useStackedLayout();

  return (
    <View
      className={cn(
        "gap-xs",
        stacked ? "items-start" : "flex-row items-center justify-between"
      )}
    >
      <Text className="text-body text-muted-foreground">{label}</Text>
      <Text
        className={cn(
          isSet && mono && "text-mono-body",
          isSet && !mono && "text-body",
          !isSet && "text-body text-muted-foreground"
        )}
      >
        {value}
      </Text>
    </View>
  );
};

/**
 * The Profile as it is now (Figma's `Card / Profile / shown`): its age,
 * height and weight in the Profile's own units, each Not Set while the User
 * hasn't given it (ADR 0035), then its measurement system, one button opening
 * Edit Profile. VoiceOver reads each value with its unit spelled out, and Not
 * Set as it shows.
 */
const ProfileCardBody = ({ profile }: { profile: Profile }) => {
  const router = useRouter();
  const { t } = useTranslation();
  const i18n = useI18n();
  const choices = useChoiceLabels();
  const system = measurementSystemOf(profile);
  const isMetric = system === "metric";

  const notSet = t("profileForm.notSet");

  // An answer as shown, or Not Set while the User hasn't given it.
  const shown = (value: number | null, format: (given: number) => string) =>
    value === null ? notSet : format(value);

  const { age: givenAge, height: givenHeight, weight: givenWeight } = profile;

  const age = shown(givenAge, (count) => t("profileForm.ageValue", { count }));
  const height = shown(givenHeight, (h) => formatHeight(i18n, h, system));
  const weight = shown(givenWeight, (w) => formatWeight(i18n, w, system));
  const units = choices.measurementSystem(system);

  const spokenHeight = shown(givenHeight, (h) =>
    spokenUnit(i18n, h, isMetric ? "cm" : "in")
  );

  const spokenWeight = shown(givenWeight, (w) =>
    spokenUnit(i18n, w, isMetric ? "kg" : "lbs")
  );

  const spoken = [
    t("profile.title"),
    `${t("profileForm.age")}, ${age}`,
    `${t("profileForm.height")}, ${spokenHeight}`,
    `${t("profileForm.weight")}, ${spokenWeight}`,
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
          <ProfileRow
            isSet={givenAge !== null}
            label={t("profileForm.age")}
            value={age}
          />
          <ProfileRow
            isSet={givenHeight !== null}
            label={t("profileForm.height")}
            value={height}
          />
          <ProfileRow
            isSet={givenWeight !== null}
            label={t("profileForm.weight")}
            value={weight}
          />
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
