import {
  formatCompactVolume,
  formatCount,
  formatNumber,
  formatTrainingTime,
  spokenCompactVolume,
  spokenTrainingTime,
} from "@fitme/i18n";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { StatItem } from "~/components/stat-item";
import { useStackedLayout } from "~/hooks/stacked-layout";
import { useI18n } from "~/lib/i18n";

const MS_PER_SECOND = 1000;

/** What a total shows while it's unread: loading, or a failed read. */
const UNAVAILABLE = "—";

/**
 * The User's Lifetime totals as one set of numbers: the Public API's
 * `data` with its `weight_unit`, and what Arnold's `show_lifetime_totals`
 * answers, flat.
 */
export interface LifetimeTotalsFigures {
  duration_seconds: number;
  volume: number;
  weight_unit: "kg" | "lbs";
  workout_count: number;
}

interface Figure {
  spoken: string;
  value: string;
}

const TOTAL_KEYS = ["workouts", "time", "volume"] as const;

type TotalKey = (typeof TOTAL_KEYS)[number];

/** The three figures, each with what VoiceOver reads for it. */
const useFigures = (
  totals: LifetimeTotalsFigures | undefined
): Record<TotalKey, Figure> => {
  const i18n = useI18n();
  const { t } = useTranslation();

  if (!totals) {
    const unavailable: Figure = {
      spoken: t("profile.totals.unavailable"),
      value: UNAVAILABLE,
    };

    return { time: unavailable, volume: unavailable, workouts: unavailable };
  }

  const {
    duration_seconds: seconds,
    volume,
    weight_unit: unit,
    workout_count: count,
  } = totals;

  const durationMs = seconds * MS_PER_SECOND;

  return {
    time: {
      spoken: spokenTrainingTime(i18n, durationMs),
      value: formatTrainingTime(i18n, durationMs),
    },
    volume: {
      spoken: spokenCompactVolume(i18n, volume, unit),
      value: formatCompactVolume(i18n, volume, unit),
    },
    workouts: {
      spoken: formatCount(i18n, "workouts", count),
      value: formatNumber(i18n, count),
    },
  };
};

const labelOf = (t: TFunction, key: TotalKey, figure: Figure) =>
  t("profile.totals.label", {
    title: t(`profile.totals.${key}`),
    value: figure.spoken,
  });

/**
 * What VoiceOver reads for all three totals, each in its spoken form:
 * `Workouts: 128 workouts. Time: 96 hours. Volume: 412.8 tonnes`.
 */
export const useLifetimeTotalsLabel = (totals: LifetimeTotalsFigures) => {
  const { t } = useTranslation();
  const figures = useFigures(totals);

  return TOTAL_KEYS.map((key) => labelOf(t, key, figures[key])).join(". ");
};

/**
 * Workouts, Time and Volume side by side (one under another at the largest
 * text sizes), as Profile's Lifetime totals and Arnold's card show them: the
 * count, the time in whole hours (minutes under an hour) and the volume in
 * its compact form, in `weight_unit`. Unread totals show "—", none of it
 * lime.
 */
export const LifetimeTotalsStats = ({
  totals,
}: {
  totals: LifetimeTotalsFigures | undefined;
}) => {
  const { t } = useTranslation();
  const stacked = useStackedLayout();
  const figures = useFigures(totals);

  return (
    <View className={stacked ? "gap-sm" : "gap-sm flex-row"}>
      {TOTAL_KEYS.map((key, index) => (
        <StatItem
          accent={index === 0 && totals !== undefined}
          accessibilityLabel={labelOf(t, key, figures[key])}
          key={key}
          stacked={stacked}
          title={t(`profile.totals.${key}`)}
          value={figures[key].value}
        />
      ))}
    </View>
  );
};
