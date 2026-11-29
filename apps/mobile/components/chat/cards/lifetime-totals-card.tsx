import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import {
  LIFETIME_TOTALS_CARD,
  shownLifetimeTotals,
} from "~/components/chat/cards/lifetime-totals-card-result";
import type { ArnoldCardProps } from "~/components/chat/cards/types";
import {
  LifetimeTotalsStats,
  useLifetimeTotalsLabel,
} from "~/components/profile/lifetime-totals-stats";
import type { LifetimeTotalsFigures } from "~/components/profile/lifetime-totals-stats";
import { Card } from "~/components/ui/card";

/**
 * The card itself (Figma's `Card / Lifetime totals`): Workouts, Time and
 * Volume as Profile shows them, one button opening Profile, VoiceOver
 * reading each total in its spoken form.
 */
const LifetimeTotalsCardBody = ({
  totals,
}: {
  totals: LifetimeTotalsFigures;
}) => {
  const router = useRouter();
  const { t } = useTranslation();
  const totalsLabel = useLifetimeTotalsLabel(totals);

  return (
    <Pressable
      accessibilityHint={t("arnold.cards.lifetimeTotals.openHint")}
      accessibilityLabel={`${t("arnold.cards.lifetimeTotals.label")}. ${totalsLabel}`}
      accessibilityRole="button"
      accessible
      className="active:opacity-80"
      onPress={() => router.push("/profile")}
      // Sentry's touch breadcrumbs would otherwise take the label, which
      // holds the User's numbers.
      sentry-label="arnold-lifetime-totals-card"
      testID={LIFETIME_TOTALS_CARD}
    >
      <Card>
        {/* The card is read as one element: TalkBack would otherwise also
            focus each total, reading every number twice. */}
        <View importantForAccessibility="no-hide-descendants">
          <LifetimeTotalsStats totals={totals} />
        </View>
      </Card>
    </Pressable>
  );
};

/**
 * Arnold's Lifetime totals card (ADR 0027), drawn from a
 * `show_lifetime_totals` result: like the Exercise history and Weekly goal
 * cards it reads none of its numbers, drawing exactly what Arnold answered in
 * the weight unit the answer carries, so his text and the card never
 * disagree. Zeros are still a card; a result this build can't read draws
 * nothing.
 */
export const LifetimeTotalsCard = ({ result }: ArnoldCardProps) => {
  const totals = shownLifetimeTotals(result);

  return totals ? <LifetimeTotalsCardBody totals={totals} /> : null;
};
