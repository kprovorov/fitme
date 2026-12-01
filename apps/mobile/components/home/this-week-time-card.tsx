import { formatShortDuration, spokenDuration } from "@fitme/i18n";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import {
  ThisWeekCardTitle,
  UNAVAILABLE,
} from "~/components/home/this-week-card-title";
import { Card } from "~/components/ui/card";
import { Text } from "~/components/ui/text";
import { useI18n } from "~/lib/i18n";

export const THIS_WEEK_TIME_CARD = "this-week-time-card";
export const THIS_WEEK_TIME = "this-week-time";
export const THIS_WEEK_TIME_DELTA = "this-week-time-delta";

const MINUTE_MS = 60_000;

/** The comparison with last week as it's shown and as VoiceOver reads it. */
interface TimeDelta {
  shown: string;
  spoken: string;
}

/**
 * The comparison with last week, shown and spoken: `+25m vs last week`,
 * `−10m vs last week`, or "Same as last week" within a minute, the
 * formatter's precision.
 */
const deltaOf = (
  t: TFunction,
  i18n: ReturnType<typeof useI18n>,
  deltaMs: number
): TimeDelta => {
  if (Math.round(deltaMs / MINUTE_MS) === 0) {
    const same = t("home.thisWeek.time.sameAsLastWeek");

    return { shown: same, spoken: same };
  }

  const shown = formatShortDuration(i18n, Math.abs(deltaMs));
  const spoken = spokenDuration(i18n, Math.abs(deltaMs));

  return deltaMs > 0
    ? {
        shown: t("home.thisWeek.time.moreThanLastWeek", { duration: shown }),
        spoken: t("home.thisWeek.time.moreThanLastWeekSpoken", {
          duration: spoken,
        }),
      }
    : {
        shown: t("home.thisWeek.time.lessThanLastWeek", { duration: shown }),
        spoken: t("home.thisWeek.time.lessThanLastWeekSpoken", {
          duration: spoken,
        }),
      };
};

interface ThisWeekTimeCardProps {
  /** This week's time minus last week's to the same point; `null` for none. */
  deltaMs: number | null;
  /** This week's training time; `null` while History is unread. */
  durationMs: number | null;
}

/**
 * The Time card: this week's training time (`2h 15m`) and, under it, the
 * signed comparison with last week up to the same weekday and time, left out
 * when last week had nothing to compare with. Unread, the time is "—" and
 * there's no comparison. Read by VoiceOver as one element, spelled out.
 */
export const ThisWeekTimeCard = ({
  deltaMs,
  durationMs,
}: ThisWeekTimeCardProps) => {
  const { t } = useTranslation();
  const i18n = useI18n();

  const delta =
    durationMs !== null && deltaMs !== null ? deltaOf(t, i18n, deltaMs) : null;

  const spoken = [
    t("home.thisWeek.time.label", {
      time:
        durationMs === null
          ? t("profile.totals.unavailable")
          : spokenDuration(i18n, durationMs),
    }),
    delta?.spoken,
  ]
    .filter(Boolean)
    .join(". ");

  return (
    <Card className="min-h-38 flex-1 justify-between">
      <View
        accessibilityLabel={spoken}
        accessible
        className="gap-sm flex-1 justify-between"
        testID={THIS_WEEK_TIME_CARD}
      >
        <View className="gap-1">
          <ThisWeekCardTitle icon="clock" title={t("history.stats.time")} />
          <Text
            adjustsFontSizeToFit
            className="text-mono-title-2-semibold"
            numberOfLines={1}
            testID={THIS_WEEK_TIME}
          >
            {durationMs === null
              ? UNAVAILABLE
              : formatShortDuration(i18n, durationMs)}
          </Text>
        </View>
        {delta ? (
          <Text
            className="text-footnote text-muted-foreground"
            testID={THIS_WEEK_TIME_DELTA}
          >
            {delta.shown}
          </Text>
        ) : null}
      </View>
    </Card>
  );
};
