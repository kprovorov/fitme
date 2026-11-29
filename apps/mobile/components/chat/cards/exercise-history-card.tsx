import { formatCount, formatDate, formatUnit, spokenUnit } from "@fitme/i18n";
import type { Translator } from "@fitme/i18n";
import { isThisYear } from "date-fns";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import {
  EXERCISE_HISTORY_CARD,
  EXERCISE_HISTORY_EMPTY,
  EXERCISE_HISTORY_ENTRY,
  EXERCISE_HISTORY_RECORD,
  bestSetOf,
  loggedSetsOf,
  shownExerciseHistory,
} from "~/components/chat/cards/exercise-history-card-result";
import type {
  ShownExerciseHistory,
  ShownHistoryResult,
} from "~/components/chat/cards/exercise-history-card-result";
import type { ArnoldCardProps } from "~/components/chat/cards/types";
import { SymbolImage } from "~/components/symbol-image";
import { Card } from "~/components/ui/card";
import { Text } from "~/components/ui/text";
import { useExerciseLookups } from "~/hooks/queries/library";
import { useI18n } from "~/lib/i18n";

type WeightUnit = ShownExerciseHistory["weight_unit"];

/**
 * A result as the card writes it (`80 kg × 6`, `Bodyweight × 12`), or, with
 * `spoken`, with its unit spelled out for VoiceOver (`80 kilograms × 6`).
 */
const resultText = (
  i18n: Translator,
  result: ShownHistoryResult,
  unit: WeightUnit,
  spoken = false
) =>
  result.weight === 0
    ? i18n.t("arnold.cards.exerciseHistory.bodyweightResult", {
        reps: result.reps,
      })
    : i18n.t("arnold.cards.exerciseHistory.result", {
        reps: result.reps,
        weight: spoken
          ? spokenUnit(i18n, result.weight, unit)
          : formatUnit(i18n, result.weight, unit),
      });

/** A session's date: `Oct 29`, with the year once it's not this one. */
const entryDate = (i18n: Translator, startedAt: string) => {
  const date = new Date(startedAt);

  return formatDate(
    i18n,
    date,
    isThisYear(date) ? "shortDayMonth" : "dayMonthYear"
  );
};

/**
 * The card itself (Figma's `Card / Exercise history`): the Exercise's name,
 * its Personal record, then a line per recent session, its date and its sets
 * with its best one, or, with no session, the empty state. One button opening
 * the Exercise's detail screen (no button for one the Library no longer
 * has), VoiceOver reading every number with its unit.
 */
const ExerciseHistoryCardBody = ({
  history,
}: {
  history: ShownExerciseHistory;
}) => {
  const router = useRouter();
  const { t } = useTranslation();
  const i18n = useI18n();
  const unit = history.weight_unit;

  const {
    lookups: [lookup],
  } = useExerciseLookups([history.exercise_slug]);

  // The name in the App language as the Library has it now, else the one
  // Arnold answered with; the numbers are only ever the answer's.
  const exercise =
    lookup?.status === "shown"
      ? { name: lookup.exercise.name, slug: lookup.exercise.slug }
      : { name: history.name, slug: history.exercise_slug };

  // An Exercise the Library no longer has opens nothing, as the other cards
  // link to nothing gone; its numbers still show.
  const opensExercise = lookup?.status !== "gone";
  const record = history.best_result;

  const entries = history.entries.map((entry) => {
    const date = entryDate(i18n, entry.session.started_at);
    const sets = formatCount(i18n, "sets", loggedSetsOf(entry).length);
    const best = bestSetOf(entry);

    return {
      date,
      id: entry.id,
      shown: best
        ? t("arnold.cards.exerciseHistory.entry", {
            result: resultText(i18n, best, unit),
            sets,
          })
        : sets,
      spoken: best
        ? t("arnold.cards.exerciseHistory.entrySpoken", {
            date,
            result: resultText(i18n, best, unit, true),
            sets,
          })
        : `${date}: ${sets}`,
    };
  });

  const spoken = [
    t("arnold.cards.exerciseHistory.label", { exercise: exercise.name }),
    record
      ? `${t("arnold.cards.exerciseHistory.personalRecord")}, ${resultText(
          i18n,
          record,
          unit,
          true
        )}`
      : null,
    ...(entries.length > 0
      ? entries.map((entry) => entry.spoken)
      : [t("arnold.cards.exerciseHistory.empty")]),
  ]
    .filter(Boolean)
    .join(". ");

  return (
    <Pressable
      accessibilityLabel={spoken}
      accessibilityRole={opensExercise ? "button" : "text"}
      accessible
      className="active:opacity-80"
      onPress={
        opensExercise
          ? () => router.push(`/exercises/${exercise.slug}`)
          : undefined
      }
      // Sentry's touch breadcrumbs would otherwise take the label, which
      // holds the User's numbers.
      sentry-label="arnold-exercise-history-card"
      testID={EXERCISE_HISTORY_CARD}
    >
      <Card>
        <View className="gap-md">
          <Text className="text-body-emphasized">{exercise.name}</Text>
          {record ? (
            <View
              // Wrapping, so the result moves under its label at the
              // largest text sizes rather than being squeezed out.
              className="gap-x-sm flex-row flex-wrap items-center"
              testID={EXERCISE_HISTORY_RECORD}
            >
              <SymbolImage
                className="text-body text-primary"
                name="trophy.fill"
              />
              <Text className="text-footnote-emphasized">
                {t("arnold.cards.exerciseHistory.personalRecord")}
              </Text>
              <Text className="text-mono-body-semibold">
                {resultText(i18n, record, unit)}
              </Text>
            </View>
          ) : null}
          {entries.length > 0 ? (
            entries.map((entry) => (
              <View
                className="gap-x-sm flex-row flex-wrap items-center justify-between"
                key={entry.id}
                testID={EXERCISE_HISTORY_ENTRY}
              >
                <Text className="text-footnote text-muted-foreground">
                  {entry.date}
                </Text>
                <Text className="text-mono-footnote text-right">
                  {entry.shown}
                </Text>
              </View>
            ))
          ) : (
            <Text
              className="text-body text-muted-foreground"
              testID={EXERCISE_HISTORY_EMPTY}
            >
              {t("arnold.cards.exerciseHistory.empty")}
            </Text>
          )}
        </View>
      </Card>
    </Pressable>
  );
};

/**
 * Arnold's Exercise history card (ADR 0027), drawn from a
 * `show_exercise_history` result: unlike the reference cards it reads none of
 * its numbers, drawing exactly what Arnold answered in the weight unit the
 * answer carries, so his text and the card never disagree. A result this
 * build can't read draws nothing.
 */
export const ExerciseHistoryCard = ({ result }: ArnoldCardProps) => {
  const history = shownExerciseHistory(result);

  return history ? <ExerciseHistoryCardBody history={history} /> : null;
};
