import type { ExperienceLevel, Goal, Place } from "@fitme/core";
import { formatCount, unitName } from "@fitme/i18n";
import type { Translator } from "@fitme/i18n";
import { Fragment, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";
import type { SFSymbol } from "sf-symbols-typescript";

import type { ArnoldCardProps } from "~/components/chat/cards/types";
import ExerciseImage from "~/components/exercises/exercise-image";
import {
  FREQUENCY_SYMBOL,
  goalSymbol,
  LEVEL_SYMBOL,
  placeSymbol,
} from "~/components/plans/plan-symbols";
import { SymbolImage } from "~/components/symbol-image";
import { Card } from "~/components/ui/card";
import { Separator } from "~/components/ui/separator";
import { Text } from "~/components/ui/text";
import { useExercises } from "~/hooks/queries/library";
import type { ShownExercise as LibraryExercise } from "~/hooks/queries/library";
import { usePlanQuery } from "~/hooks/queries/plans";
import { useProfileQuery } from "~/hooks/queries/profiles";
import { useChoiceLabels } from "~/lib/choices";
import type { ChoiceLabels } from "~/lib/choices";
import { useI18n } from "~/lib/i18n";
import { comparePlanProposal, parsePlanProposal } from "~/lib/plan-proposal";
import type {
  ProposalMark,
  ShownDetail,
  ShownExercise,
  ShownSet,
  ShownWorkout,
} from "~/lib/plan-proposal";
import { weightUnitOf } from "~/lib/profile";
import { describeSetTarget, formatSetTarget } from "~/lib/set-inputs";
import { cn } from "~/lib/utils";

export const PLAN_PROPOSAL_CARD = "arnold-plan-proposal-card";

export const PLAN_PROPOSAL_MARKS_UNAVAILABLE =
  "arnold-plan-proposal-marks-unavailable";

export const PLAN_PROPOSAL_UNCHANGED = "arnold-plan-proposal-unchanged";
export const PLAN_PROPOSAL_WORKOUT = "arnold-plan-proposal-workout";
export const PLAN_PROPOSAL_EXERCISE = "arnold-plan-proposal-exercise";
export const PLAN_PROPOSAL_DETAIL = "arnold-plan-proposal-detail";

/**
 * Text in its mark's color, from the diff tokens (a removal is
 * `destructive`), or in `fallback` when it isn't marked.
 */
const MarkedText = ({
  accessibilityLabel,
  accessibilityRole,
  children,
  className,
  fallback,
  mark,
}: {
  accessibilityLabel?: string;
  accessibilityRole?: "header";
  children: ReactNode;
  className: string;
  fallback: "card" | "muted";
  mark: ProposalMark;
}) => (
  <Text
    accessibilityLabel={accessibilityLabel}
    accessibilityRole={accessibilityRole}
    className={cn(
      className,
      mark === "added" && "text-diff-added",
      mark === "changed" && "text-diff-changed",
      mark === "removed" && "text-destructive",
      mark === null && fallback === "card" && "text-card-foreground",
      mark === null && fallback === "muted" && "text-muted-foreground"
    )}
  >
    {children}
  </Text>
);

/** `item` with its mark in words, for VoiceOver, which can't see a color. */
const spokenWithMark = (
  translator: Translator,
  item: string,
  mark: ProposalMark
) =>
  mark ? translator.t(`arnold.proposal.marks.${mark}Spoken`, { item }) : item;

/** "A, B and C", in the App language. */
const listText = (translator: Translator, names: readonly string[]) => {
  if (names.length < 2) {
    return names.join("");
  }

  const head = names
    .slice(0, -1)
    .join(translator.t("arnold.proposal.listSeparator"));

  return `${head}${translator.t("arnold.proposal.listLastSeparator")}${names.at(-1) ?? ""}`;
};

/** A run of the same set with the same mark: "2×8×80kg". */
interface SetRun {
  count: number;
  key: string;
  mark: ProposalMark;
  set: ShownSet;
}

const hundredths = (weight: number) => Math.round(weight * 100);

/**
 * Consecutive sets alike in reps, weight, rest and mark, drawn once: a run
 * never hides a set whose rest differs.
 */
const setRuns = (sets: readonly ShownSet[]): SetRun[] => {
  const runs: SetRun[] = [];

  for (const set of sets) {
    const last = runs.at(-1);

    if (
      last &&
      last.mark === set.mark &&
      last.set.reps === set.reps &&
      last.set.rest === set.rest &&
      hundredths(last.set.weight) === hundredths(set.weight)
    ) {
      last.count += 1;
    } else {
      runs.push({ count: 1, key: set.key, mark: set.mark, set });
    }
  }

  return runs;
};

const asTarget = (set: ShownSet) => ({
  reps_recommended: set.reps,
  weight_recommended: set.weight,
});

/** One set as VoiceOver reads it: its target, its rest and its mark. */
const spokenSet = (
  translator: Translator,
  set: ShownSet,
  order: number,
  weightLabel: string
) =>
  spokenWithMark(
    translator,
    translator.t("sets.plannedSet", {
      order,
      rest:
        set.rest > 0
          ? translator.t("sets.restSeconds", { count: set.rest })
          : translator.t("sets.noRest"),
      target: describeSetTarget(asTarget(set), weightLabel, translator),
    }),
    set.mark
  );

/**
 * One Exercise: its thumbnail, its Library name and its sets on one line
 * (`2×8×80kg · 8×85kg`), each marked as the proposal changes it. A whole
 * Exercise's mark (or its Workout's) colors the rows it didn't mark itself.
 */
const ProposalExercise = ({
  exercise,
  inheritedMark,
  library,
  showSeparator,
  weightLabel,
}: {
  exercise: ShownExercise;
  inheritedMark: ProposalMark;
  library: LibraryExercise | undefined;
  showSeparator: boolean;
  weightLabel: string;
}) => {
  const i18n = useI18n();
  const mark = exercise.mark ?? inheritedMark;
  const name = library?.name ?? exercise.exerciseSlug;
  const runs = setRuns(exercise.sets);
  // A set marked on its own keeps its color under a changed Exercise; one
  // inside an added or removed Exercise takes that Exercise's
  const setFallback = mark === "changed" ? null : mark;

  const spoken = [
    spokenWithMark(i18n, name, mark),
    ...exercise.sets.map((set, index) =>
      spokenSet(
        i18n,
        { ...set, mark: set.mark ?? setFallback },
        index + 1,
        weightLabel
      )
    ),
  ].join(". ");

  return (
    <View>
      <View
        accessibilityLabel={spoken}
        accessible
        className="flex-row items-center gap-2 py-3"
        testID={PLAN_PROPOSAL_EXERCISE}
      >
        <View className={cn(mark === "removed" && "opacity-40")}>
          <ExerciseImage
            exercise={{ thumbnail_url: library?.thumbnail_url ?? null }}
            radius={8}
            size={36}
          />
        </View>
        <View className="min-w-0 flex-1 gap-0.5">
          <MarkedText
            className="text-body-emphasized"
            fallback="card"
            mark={mark}
          >
            {name}
          </MarkedText>
          <Text className="text-footnote text-muted-foreground">
            {runs.map((run, index) => (
              <Fragment key={run.key}>
                {index > 0 ? " · " : ""}
                <MarkedText
                  className="text-mono-footnote"
                  fallback="muted"
                  mark={run.mark ?? setFallback}
                >
                  {`${run.count > 1 ? `${String(run.count)}×` : ""}${formatSetTarget(asTarget(run.set), weightLabel, i18n)}`}
                </MarkedText>
              </Fragment>
            ))}
          </Text>
        </View>
      </View>
      {showSeparator ? (
        <View className="flex-row gap-2">
          <View className="w-9" />
          <Separator className="flex-1" />
        </View>
      ) : null}
    </View>
  );
};

/**
 * One Workout: its head (name, Exercise count and duration, and a chevron
 * folding it) over its Exercises. A removed Workout starts folded.
 */
const ProposalWorkout = ({
  duration,
  library,
  weightLabel,
  workout,
}: {
  duration: number | null;
  library: Record<string, LibraryExercise>;
  weightLabel: string;
  workout: ShownWorkout;
}) => {
  const i18n = useI18n();
  const [isOpen, setIsOpen] = useState(workout.mark !== "removed");

  const exerciseCount = workout.exercises.filter(
    ({ mark }) => mark !== "removed"
  ).length;

  const metaParts = [
    formatCount(i18n, "exercises", exerciseCount),
    ...(duration === null
      ? []
      : [i18n.t("plannedWorkout.durationMinutes", { minutes: duration })]),
  ];

  const meta = metaParts.join(" · ");

  return (
    <View className="gap-2" testID={PLAN_PROPOSAL_WORKOUT}>
      <Pressable
        accessibilityLabel={`${spokenWithMark(i18n, workout.name, workout.mark)}, ${metaParts.join(", ")}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
        className="min-h-11 flex-row items-center gap-2 active:opacity-80"
        onPress={() => setIsOpen((open) => !open)}
      >
        <View className="min-w-0 flex-1">
          <MarkedText
            className="text-body-emphasized"
            fallback="card"
            mark={workout.mark}
          >
            {workout.name}
          </MarkedText>
          <Text className="text-footnote text-muted-foreground">{meta}</Text>
        </View>
        <View className="size-11 items-end justify-center">
          <SymbolImage
            className="text-body text-muted-foreground"
            name={isOpen ? "chevron.down" : "chevron.right"}
          />
        </View>
      </Pressable>
      {isOpen ? (
        <View>
          {workout.exercises.map((exercise, index) => (
            <ProposalExercise
              exercise={exercise}
              inheritedMark={workout.mark === "changed" ? null : workout.mark}
              key={exercise.key}
              library={library[exercise.exerciseSlug]}
              showSeparator={index < workout.exercises.length - 1}
              weightLabel={weightLabel}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
};

interface DetailItem {
  icon: SFSymbol | null;
  label: string;
  spoken: string;
}

/** A changed Plan detail as the card shows it, and its name for VoiceOver. */
const detailItem = (
  translator: Translator,
  labels: ChoiceLabels,
  { detail, value }: ShownDetail
): DetailItem => {
  const text = String(value);

  switch (detail) {
    case "goal": {
      // SAFETY: an id this build doesn't know shows as itself.
      const goal = text as Goal;

      return {
        icon: goalSymbol(goal),
        label: labels.goal(goal),
        spoken: translator.t("planEditor.goal"),
      };
    }

    case "experience_level": {
      return {
        icon: LEVEL_SYMBOL,
        // SAFETY: an id this build doesn't know shows as itself.
        label: labels.experienceLevel(text as ExperienceLevel),
        spoken: translator.t("planEditor.experience"),
      };
    }

    case "place": {
      // SAFETY: an id this build doesn't know shows as itself.
      const place = text as Place;

      return {
        icon: placeSymbol(place),
        label: labels.place(place),
        spoken: translator.t("planEditor.place"),
      };
    }

    case "frequency": {
      return {
        icon: FREQUENCY_SYMBOL,
        label: translator.t("plans.frequency", { count: Number(value) }),
        spoken: translator.t("planEditor.frequency"),
      };
    }

    case "workout_duration": {
      return {
        icon: "clock",
        label: translator.t("plannedWorkout.durationMinutes", {
          minutes: Number(value),
        }),
        spoken: translator.t("planEditor.duration"),
      };
    }

    case "description": {
      return {
        icon: null,
        label: text,
        spoken: translator.t("planEditor.description"),
      };
    }

    case "note": {
      return {
        icon: null,
        label: text,
        spoken: translator.t("arnold.proposal.note"),
      };
    }

    default: {
      return { icon: null, label: text, spoken: text };
    }
  }
};

/** The Plan details the proposal changes, each marked. */
const ProposalDetails = ({ details }: { details: readonly ShownDetail[] }) => {
  const i18n = useI18n();
  const labels = useChoiceLabels();

  if (!details.length) {
    return null;
  }

  return (
    <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
      {details.map((detail) => {
        const item = detailItem(i18n, labels, detail);

        return (
          <View
            accessibilityLabel={spokenWithMark(
              i18n,
              `${item.spoken}: ${item.label}`,
              detail.mark
            )}
            accessible
            className="flex-row items-center gap-1"
            key={detail.detail}
            testID={PLAN_PROPOSAL_DETAIL}
          >
            {item.icon ? (
              <SymbolImage
                className={cn(
                  "text-footnote",
                  detail.mark === "added" && "text-diff-added",
                  detail.mark === "changed" && "text-diff-changed",
                  detail.mark === "removed" && "text-destructive",
                  detail.mark === null && "text-muted-foreground"
                )}
                name={item.icon}
              />
            ) : null}
            <MarkedText
              className="text-footnote"
              fallback="muted"
              mark={detail.mark}
            >
              {item.label}
            </MarkedText>
          </View>
        );
      })}
    </View>
  );
};

/**
 * Arnold's Plan Proposal card for a change waiting for the User (ADR 0027),
 * drawn from the waiting `propose_plan` call's input: the Plan's name and
 * changed details, each changed Workout in full with its Exercises' sets,
 * and one line naming the Workouts left as they are. What changes is marked
 * against the Plan as the app reads it now; while it loads nothing is
 * marked, and when it can't be read the card says so. A new Plan, or an
 * input it can't read, draws nothing here.
 */
export const PlanProposalCard = ({ input }: ArnoldCardProps) => {
  const { t } = useTranslation();
  const i18n = useI18n();
  const proposal = parsePlanProposal(input);

  const { data: plan, error } = usePlanQuery({
    enabled: proposal !== null,
    variables: { id: proposal?.planId ?? "" },
  });

  const { data: profile } = useProfileQuery();

  const slugs = (proposal?.workouts ?? []).flatMap(({ exercises }) =>
    exercises.map(({ exerciseSlug }) => exerciseSlug)
  );

  const planSlugs = (plan?.workouts ?? []).flatMap(({ exercises }) =>
    exercises.map(({ exercise_slug }) => exercise_slug)
  );

  const library = useExercises([...slugs, ...planSlugs]);

  if (proposal === null) {
    return null;
  }

  // A Plan the API answers 404 for can't be compared with, as one that
  // can't be read
  const read = plan ?? null;
  const marksUnavailable = plan === null || (plan === undefined && !!error);
  const shown = comparePlanProposal(proposal, read);

  const weightLabel = unitName(
    i18n,
    read?.weight_unit ?? weightUnitOf(profile)
  );

  const unchanged = shown.unchangedWorkouts;

  return (
    <Card testID={PLAN_PROPOSAL_CARD}>
      <View className="gap-2">
        {shown.name ? (
          <MarkedText
            accessibilityLabel={spokenWithMark(
              i18n,
              shown.name,
              shown.nameMark
            )}
            accessibilityRole="header"
            className="text-title-2-emphasized"
            fallback="card"
            mark={shown.nameMark}
          >
            {shown.name}
          </MarkedText>
        ) : null}
        <ProposalDetails details={shown.details} />
        {marksUnavailable ? (
          <Text
            className="text-footnote text-muted-foreground"
            testID={PLAN_PROPOSAL_MARKS_UNAVAILABLE}
          >
            {t("arnold.proposal.marksUnavailable")}
          </Text>
        ) : null}
        {shown.workouts.length &&
        (shown.name || shown.details.length || marksUnavailable) ? (
          <Separator />
        ) : null}
        {shown.workouts.map((workout) => (
          <ProposalWorkout
            duration={shown.workoutDuration}
            key={workout.key}
            library={library}
            weightLabel={weightLabel}
            workout={workout}
          />
        ))}
        {unchanged.length ? (
          <Text
            className="text-footnote text-muted-foreground"
            testID={PLAN_PROPOSAL_UNCHANGED}
          >
            {t("arnold.proposal.unchanged", {
              count: unchanged.length,
              workouts: listText(i18n, unchanged),
            })}
          </Text>
        ) : null}
      </View>
    </Card>
  );
};
