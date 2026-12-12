import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, useWindowDimensions, View } from "react-native";
import type {
  AccessibilityActionEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollViewInstance,
} from "react-native";
import { ScopedVariables } from "uniwind";

import type { FullPlan } from "~/hooks/queries/plans";
import { useOpenWorkoutSessionQuery } from "~/hooks/queries/workout-sessions";
import { cn } from "~/lib/utils";

import RoutineCarouselCard from "./routine-carousel-card";

/** The `sm` spacing token: each card's inset from the screen's edges. */
export const CARD_INSET = 16;

/** The `xs` spacing token: the gap between cards, where the next one peeks. */
export const CARD_GAP = 8;

/** The dots under the cards, one VoiceOver element naming the card in view. */
export const ROUTINE_CAROUSEL_DOTS = "routine-carousel-dots";

/** A dot's testID prefix: each is `<prefix>-<index>-<state>`, `current` for the card in view, else `other`. */
export const ROUTINE_CAROUSEL_DOT = "routine-carousel-dot";

interface RoutineCarouselDotsProps {
  count: number;
  current: number;
  /** Brings the card at `page` into view. */
  onPage: (page: number) => void;
}

/**
 * Figma's Carousel Dots: a 6 pt dot per card, 6 pt apart, the one in view in
 * `foreground` and the rest `muted` (never lime: Start is the one lime
 * accent), centred under the cards. VoiceOver reads them as one adjustable
 * element, "Routine n of N", which follows the card a swipe (or VoiceOver's
 * own scrolling to a card) brings into view; swiping up or down on it brings
 * the next or the previous card.
 */
const RoutineCarouselDots = ({
  count,
  current,
  onPage,
}: RoutineCarouselDotsProps) => {
  const { t } = useTranslation();

  const onAccessibilityAction = ({ nativeEvent }: AccessibilityActionEvent) => {
    const step = nativeEvent.actionName === "increment" ? 1 : -1;
    const page = Math.max(0, Math.min(current + step, count - 1));

    if (page !== current) {
      onPage(page);
    }
  };

  return (
    <View className="py-xs items-center">
      <View
        accessibilityLabel={t("home.carousel.position", {
          current: current + 1,
          total: count,
        })}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        accessibilityRole="adjustable"
        accessible
        className="flex-row items-center gap-1.5"
        onAccessibilityAction={onAccessibilityAction}
        testID={ROUTINE_CAROUSEL_DOTS}
      >
        {Array.from({ length: count }, (_, index) => (
          <View
            className={cn(
              "size-1.5 rounded-full",
              // Figma's #3f3f46 inactive dot on the background.
              index === current ? "bg-foreground" : "bg-muted-foreground/30"
            )}
            // oxlint-disable-next-line react/no-array-index-key -- a dot is its position
            key={index}
            testID={`${ROUTINE_CAROUSEL_DOT}-${index}-${index === current ? "current" : "other"}`}
          />
        ))}
      </View>
    </View>
  );
};

interface RoutineCarouselProps {
  plan: FullPlan;
}

/**
 * The Plan's Routines as cards paged one at a time (Figma `Routines`), the
 * Next Routine first, then the rest in rotation order; a Routine with an open
 * Workout Session (at most one, ADR 0013) goes ahead of them all. It runs edge to edge,
 * out of the Workout tab's gutters, each card `sm` from the screen's edges
 * with the next one peeking, and dots under it mark the page.
 */
const RoutineCarousel = ({ plan }: RoutineCarouselProps) => {
  const { width } = useWindowDimensions();
  const scrollView = useRef<ScrollViewInstance>(null);
  const { data: openSession } = useOpenWorkoutSessionQuery();

  // The open Workout Session's Routine, if it's one of this Plan's.
  const openRoutineId =
    plan.routines.find(({ id }) => id === openSession?.routine?.id)?.id ?? null;

  const [position, setPosition] = useState({ openRoutineId, page: 0 });

  if (position.openRoutineId !== openRoutineId) {
    setPosition({ openRoutineId, page: openRoutineId ? 0 : position.page });
  }

  const isOpen = (routineId: string) => Number(routineId === openRoutineId);

  // A copy: plan.routines is the query cache's array, never sorted in place.
  // The rotation's first Routine is the Next one, after the open session's.
  const routines = plan.routines.toSorted(
    (a, b) => isOpen(b.id) - isOpen(a.id) || a.order - b.order
  );

  // A session opened from a later card moves that card to the front: scroll
  // back to it, or the card now at the old offset shows instead.
  useEffect(() => {
    if (openRoutineId) {
      scrollView.current?.scrollTo({ animated: false, x: 0 });
    }
  }, [openRoutineId]);
  // The page scrolled to, kept in range when the Plan's Routines change and
  // through an overscroll past either end.
  const shownPage = Math.max(0, Math.min(position.page, routines.length - 1));
  const cardWidth = width - 2 * CARD_INSET;
  const pageWidth = cardWidth + CARD_GAP;

  const onScroll = ({
    nativeEvent,
  }: NativeSyntheticEvent<NativeScrollEvent>) => {
    setPosition({
      openRoutineId,
      page: Math.round(nativeEvent.contentOffset.x / pageWidth),
    });
  };

  const showPage = (page: number) => {
    setPosition({ openRoutineId, page });
    scrollView.current?.scrollTo({ animated: true, x: page * pageWidth });
  };

  return (
    <View className="-mx-sm">
      <ScrollView
        contentContainerClassName="gap-xs px-sm"
        decelerationRate="fast"
        disableIntervalMomentum
        horizontal
        onScroll={onScroll}
        ref={scrollView}
        scrollEventThrottle={16}
        showsHorizontalScrollIndicator={false}
        snapToInterval={pageWidth}
        testID="routine-carousel"
      >
        {routines.map((routine, index) => (
          <ScopedVariables
            key={routine.id}
            variables={{ "--carousel-card-width": cardWidth }}
          >
            <View className="w-(--carousel-card-width)">
              <RoutineCarouselCard
                durationMinutes={plan.workout_duration}
                isNext={index === 0}
                planId={plan.id}
                routine={routine}
              />
            </View>
          </ScopedVariables>
        ))}
      </ScrollView>
      {routines.length > 1 ? (
        <RoutineCarouselDots
          count={routines.length}
          current={shownPage}
          onPage={showPage}
        />
      ) : null}
    </View>
  );
};

export default RoutineCarousel;
