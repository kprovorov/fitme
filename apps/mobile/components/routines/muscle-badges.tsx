import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import type { LayoutChangeEvent } from "react-native";
import { ScopedVariables } from "uniwind";

import { Badge } from "~/components/ui/badge";
import { Text } from "~/components/ui/text";

/** The `xs` spacing token: the gap between badges. */
const BADGE_GAP = 8;

/** A badge: its key and its name. */
export interface MuscleBadge {
  key: string;
  name: string;
}

interface Fit {
  /** The first badge's widest, when even it alone doesn't fit; else none. */
  firstMaxWidth: number | null;
  /** How many badges show before "+N". */
  shown: number;
}

/**
 * How many badges fit one row of `rowWidth`, in order, leaving room for a
 * "+N" badge (`moreWidth`) when some don't: the most that fit, and always
 * the first, cut to the width left beside "+N" when even it doesn't.
 */
const fitBadges = (
  rowWidth: number,
  widths: readonly number[],
  moreWidth: number
): Fit => {
  for (let shown = widths.length; shown >= 1; shown -= 1) {
    const badges = widths
      .slice(0, shown)
      .reduce((sum, width) => sum + width, BADGE_GAP * (shown - 1));

    const more = shown < widths.length ? BADGE_GAP + moreWidth : 0;

    if (badges + more <= rowWidth) {
      return { firstMaxWidth: null, shown };
    }
  }

  const more = widths.length > 1 ? BADGE_GAP + moreWidth : 0;

  return { firstMaxWidth: Math.max(0, rowWidth - more), shown: 1 };
};

interface MuscleBadgesProps {
  /** The badges in rank order; none draws no row. */
  badges: readonly MuscleBadge[];
  /** The row's testID; each badge's is `<testID>-<key>`, its "+N" `<testID>-more`. */
  testID: string;
}

/**
 * One line of `secondary` Badges: as many as fit, in order, then a "+N"
 * Badge for the rest, the first always shown (cut with "…" when even it
 * doesn't fit). The fit is measured from layout: the row's width, and each
 * badge's and the "+N"'s own width in a hidden copy of them all, so it
 * follows Dynamic Type and the screen's width. Until they're measured every
 * badge shows, clipped by the row. Decoration: the caller speaks the names.
 */
export const MuscleBadges = ({ badges, testID }: MuscleBadgesProps) => {
  const { t } = useTranslation();
  const [rowWidth, setRowWidth] = useState<number>();
  const [widths, setWidths] = useState<Readonly<Record<string, number>>>({});
  const [moreWidth, setMoreWidth] = useState<number>();

  if (badges.length === 0) {
    return null;
  }

  const measure =
    (key: string) =>
    ({ nativeEvent }: LayoutChangeEvent) => {
      const { width } = nativeEvent.layout;
      setWidths((current) =>
        current[key] === width ? current : { ...current, [key]: width }
      );
    };

  // Each badge's measured width; one not measured yet is left out.
  const badgeWidths = badges.flatMap(({ key }) =>
    key in widths ? [widths[key] ?? 0] : []
  );

  const needsMore = badges.length > 1;

  const fit =
    rowWidth !== undefined &&
    badgeWidths.length === badges.length &&
    (!needsMore || moreWidth !== undefined)
      ? fitBadges(rowWidth, badgeWidths, moreWidth ?? 0)
      : { firstMaxWidth: null, shown: badges.length };

  const shown = badges.slice(0, fit.shown);
  const hidden = badges.length - shown.length;

  // The widest "+N" there can be: every badge but the first behind it.
  const widestMore = t("home.card.moreMuscleGroups", {
    count: badges.length - 1,
  });

  return (
    <View>
      <View
        accessibilityElementsHidden
        className="gap-xs absolute top-0 left-0 flex-row opacity-0"
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
      >
        {badges.map(({ key, name }) => (
          <Badge
            key={key}
            onLayout={measure(key)}
            testID={`${testID}-measure-${key}`}
            variant="secondary"
          >
            <Text numberOfLines={1}>{name}</Text>
          </Badge>
        ))}
        {needsMore ? (
          <Badge
            onLayout={({ nativeEvent }) =>
              setMoreWidth(nativeEvent.layout.width)
            }
            testID={`${testID}-measure-more`}
            variant="secondary"
          >
            <Text numberOfLines={1}>{widestMore}</Text>
          </Badge>
        ) : null}
      </View>
      <View
        className="gap-xs flex-row overflow-hidden"
        onLayout={({ nativeEvent }) => setRowWidth(nativeEvent.layout.width)}
        testID={testID}
      >
        {shown.map(({ key, name }, index) => {
          const badge = (
            <Badge
              className={
                index === 0 && fit.firstMaxWidth !== null
                  ? "max-w-(--muscle-badge-max-width)"
                  : undefined
              }
              key={key}
              testID={`${testID}-${key}`}
              variant="secondary"
            >
              {/* Shrinkable, so a capped first badge ends in "…". */}
              <Text className="shrink" numberOfLines={1}>
                {name}
              </Text>
            </Badge>
          );

          return index === 0 && fit.firstMaxWidth !== null ? (
            <ScopedVariables
              key={key}
              variables={{ "--muscle-badge-max-width": fit.firstMaxWidth }}
            >
              {badge}
            </ScopedVariables>
          ) : (
            badge
          );
        })}
        {hidden > 0 ? (
          <Badge testID={`${testID}-more`} variant="secondary">
            <Text numberOfLines={1}>
              {t("home.card.moreMuscleGroups", { count: hidden })}
            </Text>
          </Badge>
        ) : null}
      </View>
    </View>
  );
};
