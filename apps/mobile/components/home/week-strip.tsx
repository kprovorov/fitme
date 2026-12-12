import { thisWeek } from "@fitme/core";
import type { ThisWeekDay } from "@fitme/core";
import { formatDate, formatNumber } from "@fitme/i18n";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { DAY_INITIAL_MAX_FONT_SCALE } from "~/components/home/this-week-card-title";
import { SymbolImage } from "~/components/symbol-image";
import { Badge } from "~/components/ui/badge";
import { Text } from "~/components/ui/text";
import type { WeeklyGoals } from "~/hooks/queries/weekly-goals";
import type { WorkoutSessionHistory } from "~/hooks/queries/workout-sessions";
import { useNow } from "~/hooks/use-now";
import { useI18n } from "~/lib/i18n";
import { cn } from "~/lib/utils";

export const WEEK_STRIP = "week-strip";
export const WEEK_STRIP_HEADING = "week-strip-heading";
export const WEEK_STRIP_MONTH = "week-strip-month";
export const WEEK_STRIP_YEAR = "week-strip-year";
export const WEEK_STRIP_STREAK = "week-strip-streak";

/**
 * A day's testID prefix: its circle is `week-strip-day-<n>-<state>`, `n` its
 * position Monday (0) to Sunday (6) and `state` how it's drawn.
 */
export const WEEK_STRIP_DAY = "week-strip-day";

/** How often the week is worked out again, so today and Monday roll over. */
const CLOCK_INTERVAL_MS = 60_000;

/**
 * How a day looks: trained (lime), today (ringed in lime, filled too when
 * trained), a past day not trained (grey) or one still to come (a dim
 * outline).
 */
export type WeekDayState =
  | "future"
  | "missed"
  | "today"
  | "trained"
  | "trainedToday";

const isSameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/**
 * A day's state on the clock and History. With History unread (`trained`
 * `null`) no day is filled, and a past day is drawn as one still to come,
 * never as missed: nothing says it wasn't trained.
 */
const dayStateOf = (
  day: ThisWeekDay,
  trained: boolean | null,
  now: Date
): WeekDayState => {
  if (isSameDay(day.date, now)) {
    return trained ? "trainedToday" : "today";
  }

  if (trained) {
    return "trained";
  }

  return trained === null || day.date.getTime() > now.getTime()
    ? "future"
    : "missed";
};

/**
 * How far a day's number grows with the text size: as far as it still fits
 * its 32 pt circle, ringed and filled today included.
 */
const DAY_NUMBER_MAX_FONT_SCALE = 1.5;

/**
 * One day of the strip (Figma's WeekDay): a 32 pt circle holding its date
 * over its short weekday.
 */
const WeekDay = ({
  day,
  index,
  state,
}: {
  day: ThisWeekDay;
  index: number;
  state: WeekDayState;
}) => {
  const i18n = useI18n();
  const filled = state === "trained" || state === "trainedToday";
  const circleTestID = `${WEEK_STRIP_DAY}-${index}-${state}`;

  const date = (
    <Text
      className={cn(
        "text-caption-2-emphasized",
        filled && "text-primary-foreground",
        (state === "today" || state === "missed") && "text-foreground",
        state === "future" && "text-muted-foreground"
      )}
      maxFontSizeMultiplier={DAY_NUMBER_MAX_FONT_SCALE}
    >
      {/* The bare number, never `28日`, which wouldn't fit the circle. */}
      {formatNumber(i18n, day.date.getDate())}
    </Text>
  );

  return (
    <View className="min-h-11 flex-1 items-center justify-center gap-1">
      {state === "trainedToday" ? (
        <View
          className="border-primary size-8 items-center justify-center rounded-full border-2 p-0.5"
          testID={circleTestID}
        >
          <View className="bg-primary size-full items-center justify-center rounded-full">
            {date}
          </View>
        </View>
      ) : (
        <View
          className={cn(
            "size-8 items-center justify-center rounded-full",
            state === "trained" && "bg-primary",
            state === "missed" && "bg-card",
            state === "today" && "border-primary border-2",
            state === "future" && "border-card border-2"
          )}
          testID={circleTestID}
        >
          {date}
        </View>
      )}
      <Text
        className="text-caption-2-emphasized text-muted-foreground"
        maxFontSizeMultiplier={DAY_INITIAL_MAX_FONT_SCALE}
      >
        {formatDate(i18n, day.date, "weekday")}
      </Text>
    </View>
  );
};

/**
 * The streak's number, its group separators included (`1,000`, `1 000`), so
 * it can be set apart from the words around it wherever a language puts them.
 */
const NUMBER_PATTERN = /(?<count>\d(?:[\d.,\u00A0\u202F ]*\d)?)/u;

/**
 * The streak's text in parts, the number in `foreground` and the words muted
 * (Figma's Streak Pill), each part keeping its own spaces.
 */
const streakParts = (text: string) =>
  text
    .split(NUMBER_PATTERN)
    .filter((part) => part !== "")
    .map((part, position) => ({
      key: `${position}:${part}`,
      numeric: NUMBER_PATTERN.test(part),
      text: part,
    }));

interface WeekStripProps {
  /** Every finished Workout Session; `undefined` while unread (or failed). */
  history: WorkoutSessionHistory | undefined;
  /** The Weekly goals, for the streak; `undefined` while unread (or failed). */
  weeklyGoals: WeeklyGoals | undefined;
}

/**
 * The top of the Workout tab with an active Plan (Figma's This Week Section):
 * this month's name, standalone and capitalised, with the year muted after
 * it; the Weekly streak's pill beside them (hidden at 0 and while the Weekly
 * goals are unread); and the device-clock week, Monday–Sunday, each day
 * filled from History through `@fitme/core`'s `thisWeek` (no fill while
 * History is unread) and today ringed. The whole of it is one button
 * opening History, one element for VoiceOver.
 */
export const WeekStrip = ({ history, weeklyGoals }: WeekStripProps) => {
  const { t } = useTranslation();
  const i18n = useI18n();
  const router = useRouter();
  const now = new Date(useNow(true, CLOCK_INTERVAL_MS));
  const week = thisWeek(history?.sessions ?? [], now);
  const historyRead = history !== undefined;

  const states = week.days.map((day) =>
    dayStateOf(day, historyRead ? day.trained : null, now)
  );

  const streak = weeklyGoals?.streak ?? 0;
  const showStreak = streak > 0;

  let spokenDays: string | null = null;

  if (historyRead) {
    const trainedDays = week.days.flatMap((day) =>
      day.trained ? [formatDate(i18n, day.date, "longWeekday")] : []
    );

    spokenDays =
      trainedDays.length > 0
        ? t("home.week.trainedOn", { days: trainedDays.join(", ") })
        : t("home.week.noDaysTrained");
  }

  const sentences: string[] = [];

  for (const part of [
    formatDate(i18n, now, "monthYear"),
    spokenDays,
    showStreak ? t("history.streak.spoken", { count: streak }) : null,
  ]) {
    if (part) {
      const last = sentences.length - 1;

      // A sentence each; `грудень 2026 р.` ends one already.
      if (last >= 0 && !sentences[last].endsWith(".")) {
        sentences[last] = `${sentences[last]}.`;
      }

      sentences.push(part);
    }
  }

  const spoken = sentences.join(" ");

  const monthYear = formatDate(i18n, now, "monthYear");
  const yearText = String(now.getFullYear());
  // The year where the language puts it: after the month (`December 2026`),
  // or before it in Japanese, Korean and Chinese (`2026年12月`).
  const yearFirst = monthYear.trimStart().startsWith(yearText);

  // On one line, shrinking when the month alone is wider than the screen (the
  // largest text sizes), so it never breaks inside the word.
  const month = (
    <Text
      adjustsFontSizeToFit
      className="text-title-2-emphasized shrink"
      numberOfLines={1}
      testID={WEEK_STRIP_MONTH}
    >
      {formatDate(i18n, now, "standaloneMonth")}
    </Text>
  );

  const year = (
    <Text
      className="text-title-2-emphasized text-muted-foreground"
      testID={WEEK_STRIP_YEAR}
    >
      {yearText}
    </Text>
  );

  return (
    <Pressable
      accessibilityHint={t("home.week.openHint")}
      accessibilityLabel={spoken}
      accessibilityRole="button"
      accessible
      className="gap-xs active:opacity-80"
      onPress={() => router.navigate("/history")}
      // Sentry's touch breadcrumbs would otherwise take the label, which
      // holds the days the User trained.
      sentry-label="home-week-strip"
      testID={WEEK_STRIP}
    >
      {/* Wrapping, so the streak drops under the month at the largest text
          sizes rather than squeezing it. */}
      <View className="gap-x-sm flex-row flex-wrap items-center justify-between gap-y-1">
        {/* Month and year wrap as words, the year under the month when both
            don't fit on one line. */}
        <View
          className="shrink flex-row flex-wrap items-baseline gap-x-1.5"
          testID={WEEK_STRIP_HEADING}
        >
          {yearFirst ? (
            <>
              {year}
              {month}
            </>
          ) : (
            <>
              {month}
              {year}
            </>
          )}
        </View>
        {showStreak ? (
          <Badge
            className="max-w-full"
            testID={WEEK_STRIP_STREAK}
            variant="secondary"
          >
            <SymbolImage
              className="text-footnote-emphasized text-primary"
              name="flame.fill"
            />
            <Text className="shrink">
              {streakParts(t("home.week.streak", { count: streak })).map(
                (part) => (
                  <Text
                    className={
                      part.numeric
                        ? "text-footnote-emphasized text-foreground"
                        : "text-footnote text-muted-foreground"
                    }
                    key={part.key}
                  >
                    {part.text}
                  </Text>
                )
              )}
            </Text>
          </Badge>
        ) : null}
      </View>
      <View className="py-xs flex-row items-center justify-between">
        {week.days.map((day, index) => (
          <WeekDay
            day={day}
            index={index}
            key={day.date.toISOString()}
            state={states[index]}
          />
        ))}
      </View>
    </Pressable>
  );
};
