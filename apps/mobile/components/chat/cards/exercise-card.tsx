import { exerciseNameFromSlug } from "@fitme/library-sdk";
import { useRouter } from "expo-router";
import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import {
  ArnoldCardShell,
  SkeletonBar,
} from "~/components/chat/cards/card-shell";
import type { ArnoldCardState } from "~/components/chat/cards/card-shell";
import {
  EXERCISE_CARD,
  EXERCISE_LIST_CARD,
  shownExerciseSlugs,
} from "~/components/chat/cards/exercise-card-result";
import type { ArnoldCardProps } from "~/components/chat/cards/registry";
import { ExerciseBadges } from "~/components/exercises/exercise-badges";
import ExerciseImage from "~/components/exercises/exercise-image";
import {
  ExerciseRowChevron,
  ExerciseRowContent,
} from "~/components/exercises/exercise-row";
import { Card } from "~/components/ui/card";
import { Separator } from "~/components/ui/separator";
import { Text } from "~/components/ui/text";
import { useExerciseLookups } from "~/hooks/queries/library";
import type { ExerciseLookup } from "~/hooks/queries/library";
import { useChoiceLabels } from "~/lib/choices";
import type { ExerciseSummary } from "~/lib/exercises";

/** Where the card as a whole stands, from where each Exercise does. */
const cardState = (
  lookups: readonly ExerciseLookup[],
  isRetrying: boolean,
  retry: () => void
): ArnoldCardState => {
  if (lookups.some(({ status }) => status === "loading")) {
    return { status: "loading" };
  }

  const failed = lookups.find(
    (lookup): lookup is Extract<ExerciseLookup, { status: "failed" }> =>
      lookup.status === "failed"
  );

  if (failed) {
    return {
      error: failed.error,
      isRetrying,
      onRetry: retry,
      status: "failed",
    };
  }

  if (lookups.every(({ status }) => status === "gone")) {
    return { status: "gone" };
  }

  return { status: "shown" };
};

/**
 * What VoiceOver reads for an Exercise, as the Library's row reads it: its
 * name, then its Muscle groups.
 */
const useRowLabel = () => {
  const labels = useChoiceLabels();

  return (exercise: Pick<ExerciseSummary, "muscle_groups" | "name">) =>
    [exercise.name, ...exercise.muscle_groups.map(labels.muscleGroup)].join(
      ", "
    );
};

/** One Exercise (Figma's `Card / Exercise`): its row, then its badges. */
const SingleExercise = ({ exercise }: { exercise: ExerciseSummary }) => {
  const router = useRouter();
  const labels = useChoiceLabels();
  const rowLabel = useRowLabel();

  const handlePress = () => {
    router.push(`/exercises/${exercise.slug}`);
  };

  return (
    <Pressable
      accessibilityLabel={rowLabel(exercise)}
      accessibilityRole="button"
      className="active:opacity-70"
      onPress={handlePress}
      testID={EXERCISE_CARD}
    >
      <Card>
        <View className="gap-md">
          <View className="gap-sm flex-row items-center">
            <ExerciseImage exercise={exercise} radius={8} size={50} />
            <View className="flex-1">
              <Text variant="large">{exercise.name}</Text>
              {exercise.muscle_groups.length > 0 && (
                <Text variant="muted">
                  {exercise.muscle_groups.map(labels.muscleGroup).join(", ")}
                </Text>
              )}
            </View>
            <ExerciseRowChevron />
          </View>
          <ExerciseBadges
            difficulty={exercise.difficulty}
            equipment={exercise.equipment}
            movementPatterns={[]}
          />
        </View>
      </Card>
    </Pressable>
  );
};

/**
 * One row of the list: the Exercise as the Library lists it, opening its
 * detail screen, or, when the Library no longer has it, its slug's name
 * saying so, which opens nothing.
 */
const ListRow = ({ lookup }: { lookup: ExerciseLookup }) => {
  const router = useRouter();
  const { t } = useTranslation();

  if (lookup.status !== "shown") {
    const name = exerciseNameFromSlug(lookup.slug);
    const gone = t("arnold.cards.exercise.gone");

    return (
      <View
        accessibilityLabel={`${name}, ${gone}`}
        accessible
        className="flex-row items-center gap-2 px-4 py-3"
      >
        <ExerciseImage
          exercise={{ thumbnail_url: null }}
          radius={8}
          size={50}
        />
        <View className="flex-1">
          <Text variant="large">{name}</Text>
          <Text variant="muted">{gone}</Text>
        </View>
      </View>
    );
  }

  const { exercise } = lookup;

  return (
    <ExerciseRowContent
      exercise={exercise}
      onPress={() => {
        router.push(`/exercises/${exercise.slug}`);
      }}
      trailing={<ExerciseRowChevron />}
    />
  );
};

/** Several Exercises (Figma's `Card / Exercise list`): one card of rows. */
const ExerciseList = ({ lookups }: { lookups: readonly ExerciseLookup[] }) => (
  <Card padding="none" testID={EXERCISE_LIST_CARD}>
    {lookups.map((lookup, index) => (
      <Fragment key={lookup.slug}>
        {index > 0 && <Separator />}
        <ListRow lookup={lookup} />
      </Fragment>
    ))}
  </Card>
);

/** The single card's skeleton: the row's thumbnail and lines, two badges. */
const SingleSkeleton = () => (
  <View className="gap-md">
    <View className="gap-sm flex-row items-center">
      <View className="bg-muted size-12.5 rounded-lg" />
      <View className="gap-xs flex-1">
        <SkeletonBar className="h-4 w-full" />
        <SkeletonBar className="h-3 w-1/2" />
      </View>
    </View>
    <View className="gap-xs flex-row">
      <SkeletonBar className="h-5.5 w-23" />
      <SkeletonBar className="h-5.5 w-27.5" />
    </View>
  </View>
);

/** The list's skeleton: one row per Exercise. */
const ListSkeleton = ({ count }: { count: number }) =>
  Array.from({ length: count }, (_, index) => (
    <Fragment key={index}>
      {index > 0 && <Separator />}
      <View className="flex-row items-center gap-2 px-4 py-3">
        <View className="bg-muted size-12.5 rounded-lg" />
        <View className="gap-xs flex-1">
          <SkeletonBar className="h-4 w-full" />
          <SkeletonBar className="h-3 w-1/2" />
        </View>
      </View>
    </Fragment>
  ));

/**
 * Arnold's Exercise card (ADR 0027), drawn from a `show_exercises` result:
 * one Exercise as a card with its thumbnail, name, Muscle groups, Equipment
 * and Difficulty, or several as rows of one card, in the order Arnold gave.
 * Each is read through the app's Exercise queries in the App language, so it
 * shows the Exercise as it is now, never Arnold's answer, and tapping one
 * opens its Exercise detail screen.
 */
export const ExerciseCard = ({ result }: ArnoldCardProps) => {
  const { t } = useTranslation();
  const slugs = shownExerciseSlugs(result);
  const { isRetrying, lookups, retry } = useExerciseLookups(slugs);

  if (lookups.length === 0) {
    return null;
  }

  const isSingle = lookups.length === 1;
  const state = cardState(lookups, isRetrying, retry);
  const [first] = lookups;

  return (
    <ArnoldCardShell
      failedTitle={t(
        isSingle
          ? "arnold.cards.exercise.failed"
          : "arnold.cards.exercises.failed"
      )}
      goneMessage={t(
        isSingle ? "arnold.cards.exercise.gone" : "arnold.cards.exercises.gone"
      )}
      loadingLabel={t("exercise.spoken.loading")}
      skeleton={
        isSingle ? <SingleSkeleton /> : <ListSkeleton count={lookups.length} />
      }
      skeletonPadding={isSingle ? "default" : "none"}
      state={state}
    >
      {isSingle && first?.status === "shown" ? (
        <SingleExercise exercise={first.exercise} />
      ) : (
        <ExerciseList lookups={lookups} />
      )}
    </ArnoldCardShell>
  );
};
