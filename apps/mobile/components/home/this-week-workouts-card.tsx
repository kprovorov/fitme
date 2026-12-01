import type { ThisWeekDay } from "@fitme/core";
import { formatDate } from "@fitme/i18n";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import {
  DAY_INITIAL_MAX_FONT_SCALE,
  ThisWeekCardTitle,
  UNAVAILABLE,
} from "~/components/home/this-week-card-title";
import { SymbolImage } from "~/components/symbol-image";
import { Badge } from "~/components/ui/badge";
import { Card } from "~/components/ui/card";
import { Text } from "~/components/ui/text";
import { useI18n } from "~/lib/i18n";
import { cn } from "~/lib/utils";

export const THIS_WEEK_WORKOUTS_CARD = "this-week-workouts-card";
export const THIS_WEEK_PROGRESS = "this-week-progress";
export const THIS_WEEK_STREAK = "this-week-streak";

type DayState = "future" | "missed" | "today" | "trained" | "trainedToday";

const isSameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/**
 * How a day's circle looks: trained (a lime check), today (ringed), missed,
 * or still to come. With History unread (`trained` `null`) a past day is
 * drawn as one still to come, never as missed.
 */
const dayStateOf = (
  day: ThisWeekDay,
  trained: boolean | null,
  now: Date
): DayState => {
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

/** A count and the words around it, which Figma sets in two fonts. */
const NUMBER_PATTERN = /(?<count>\+?\d+)/u;

/**
 * The progress line in parts, the numbers (`3`, `4`, `+1`) in mono and the
 * words between them (`of`, `з`) in the text font, as Figma draws it.
 */
const progressParts = (text: string) =>
  text
    .split(NUMBER_PATTERN)
    .filter((part) => part !== "")
    .map((part, position) => ({
      key: `${position}:${part}`,
      numeric: NUMBER_PATTERN.test(part),
      text: part,
    }));

const Check = () => (
  <SymbolImage
    className="text-footnote-emphasized text-primary-foreground"
    name="checkmark"
  />
);

/**
 * One day of the week (Figma's WeekDay): its circle over its initial. A
 * trained day is lime with a check; today is ringed in lime (around the lime
 * circle when today is trained too); a day still to come is a faint outline.
 */
const DayCircle = ({ day, state }: { day: ThisWeekDay; state: DayState }) => {
  const i18n = useI18n();

  return (
    <View className="min-h-11 flex-1 items-center justify-center gap-1">
      {state === "trainedToday" ? (
        <View className="border-primary size-8 items-center justify-center rounded-full border-2 p-0.5">
          <View className="bg-primary size-full items-center justify-center rounded-full">
            <Check />
          </View>
        </View>
      ) : (
        <View
          className={cn(
            "size-8 items-center justify-center rounded-full",
            state === "trained" && "bg-primary",
            state === "missed" && "bg-secondary",
            state === "today" && "bg-secondary border-primary border-2",
            state === "future" && "border-muted-foreground border opacity-45"
          )}
        >
          {state === "trained" ? <Check /> : null}
        </View>
      )}
      <Text
        maxFontSizeMultiplier={DAY_INITIAL_MAX_FONT_SCALE}
        className={cn(
          "text-caption-2-emphasized",
          state === "today" || state === "trainedToday"
            ? "text-foreground"
            : "text-muted-foreground"
        )}
      >
        {formatDate(i18n, day.date, "narrowWeekday")}
      </Text>
    </View>
  );
};

interface ThisWeekWorkoutsCardProps {
  /** This week's days, from the This Week helper. */
  days: ThisWeekDay[];
  /** This week's counted Workout Sessions; `null` while History is unread. */
  done: number | null;
  /** This week's goal; `null` while the Weekly goals are unread. */
  goal: number | null;
  /** The time the week is read at, for today's ring. */
  now: Date;
  /** The Weekly streak; `null` while the Weekly goals are unread. */
  streak: number | null;
}

/**
 * The Workouts card (Figma's Weekly Consistency): this week against the
 * Weekly goal as History writes it (`3 of 4`, `4 of 4 +1`), the Weekly streak
 * beside it (hidden at 0), and a circle for each day Monday–Sunday. Unread
 * values show "—". The whole card is one button opening History.
 */
export const ThisWeekWorkoutsCard = ({
  days,
  done,
  goal,
  now,
  streak,
}: ThisWeekWorkoutsCardProps) => {
  const { t } = useTranslation();
  const i18n = useI18n();
  const router = useRouter();
  const historyRead = done !== null;

  const states = days.map((day) =>
    dayStateOf(day, historyRead ? day.trained : null, now)
  );

  const known = done !== null && goal !== null;
  const extra = known ? Math.max(0, done - goal) : 0;

  let progress = UNAVAILABLE;
  let spokenProgress = t("profile.totals.unavailable");

  if (known) {
    progress =
      extra > 0
        ? t("home.thisWeek.workouts.overGoal", { extra, goal })
        : t("home.thisWeek.workouts.progress", { done, goal });

    spokenProgress = [
      t("history.weeklyGoal.progress", {
        count: goal,
        done: Math.min(done, goal),
      }),
      extra > 0 ? t("history.weeklyGoal.overGoal", { count: extra }) : null,
    ]
      .filter(Boolean)
      .join(", ");
  }

  const trainedDays = historyRead
    ? days.flatMap((day) =>
        day.trained ? [formatDate(i18n, day.date, "longWeekday")] : []
      )
    : [];

  let spokenDays: string | null = null;

  if (historyRead) {
    spokenDays =
      trainedDays.length > 0
        ? t("home.thisWeek.workouts.trainedOn", {
            days: trainedDays.join(", "),
          })
        : t("home.thisWeek.workouts.noDaysTrained");
  }

  const showStreak = streak !== null && streak > 0;

  const spoken = [
    t("home.thisWeek.workouts.label", { progress: spokenProgress }),
    showStreak ? t("history.streak.spoken", { count: streak }) : null,
    spokenDays,
  ]
    .filter(Boolean)
    .join(". ");

  return (
    <Pressable
      accessibilityHint={t("home.thisWeek.workouts.openHint")}
      accessibilityLabel={spoken}
      accessibilityRole="button"
      accessible
      className="active:opacity-80"
      onPress={() => router.navigate("/history")}
      // Sentry's touch breadcrumbs would otherwise take the label, which
      // holds the User's numbers.
      sentry-label="home-this-week-workouts"
      testID={THIS_WEEK_WORKOUTS_CARD}
    >
      <Card>
        <View className="gap-sm">
          <View className="gap-1">
            {/* Wrapping, so the streak drops under the title at the largest
              text sizes rather than squeezing it. */}
            <View className="gap-x-sm flex-row flex-wrap items-center justify-between gap-y-1">
              <ThisWeekCardTitle
                icon="calendar"
                title={t("history.stats.workouts")}
              />
              {showStreak ? (
                <Badge
                  className="max-w-full"
                  testID={THIS_WEEK_STREAK}
                  variant="secondary"
                >
                  <SymbolImage
                    className="text-footnote-emphasized text-primary"
                    name="flame.fill"
                  />
                  <Text className="shrink">
                    {t("home.thisWeek.workouts.streak", { count: streak })}
                  </Text>
                </Badge>
              ) : null}
            </View>
            <Text className="text-title-2" testID={THIS_WEEK_PROGRESS}>
              {progressParts(progress).map((part) => (
                <Text
                  className={
                    part.numeric ? "text-mono-title-2-semibold" : "text-title-2"
                  }
                  key={part.key}
                >
                  {part.text}
                </Text>
              ))}
            </Text>
          </View>
          <View className="flex-row items-center justify-between">
            {days.map((day, index) => (
              <DayCircle
                day={day}
                key={day.date.toISOString()}
                state={states[index]}
              />
            ))}
          </View>
        </View>
      </Card>
    </Pressable>
  );
};
