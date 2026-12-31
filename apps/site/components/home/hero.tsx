import {
  IconArrowDown,
  IconArrowUpRight,
  IconCheck,
  IconMessageCircle,
  IconPlus,
} from "@tabler/icons-react";

import { AppStoreBadge } from "@/components/app-store-badge";
import { IconTile } from "@/components/icon-tile";
import { PhoneShot } from "@/components/phone-shot";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Container } from "@/components/ui/container";
import homeShot from "@/public/screens/home.png";
import workoutExerciseShot from "@/public/screens/workout-exercise.png";

const Hero = () => (
  <section aria-labelledby="hero-heading" className="w-full overflow-hidden">
    <Container>
      <div className="grid grid-cols-1 items-center gap-16 pt-12 pb-16 sm:pt-16 lg:grid-cols-[1fr_1.1fr] lg:gap-8">
        <div className="flex flex-col items-start gap-8">
          <Badge variant="outline">
            <span
              aria-hidden="true"
              className="bg-primary size-1.5 rounded-full"
            />
            AI WORKOUT TRACKER &amp; PLANNER
          </Badge>
          <h1
            className="text-display-1 sm:text-display-0 font-bold tracking-tight"
            id="hero-heading"
          >
            <span className="block">Your plan.</span>
            <span className="block">Your lifts.</span>
            <span className="text-primary block">Your Arnold.</span>
          </h1>
          <p className="text-title-3 text-muted-foreground max-w-128 text-pretty">
            Get a training plan built around your goals, experience, and
            schedule. Track every set, see your progress, and chat with Arnold,
            Fitme’s AI, who knows your plan and workout history.
          </p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
            <AppStoreBadge location="home_hero" />
            <Button
              asChild
              icon={IconArrowUpRight}
              iconPosition="trailing"
              size="lg"
              variant="secondary"
            >
              <a href="#how-it-works">See how it works</a>
            </Button>
          </div>
          <p className="text-footnote text-muted-foreground flex items-center gap-2">
            <IconCheck aria-hidden="true" className="text-primary size-4" />
            Made for iPhone. Made for your goals.
          </p>
        </div>

        <figure className="relative flex flex-col items-center gap-6">
          <figcaption className="text-footnote text-muted-foreground order-last uppercase sm:mt-18">
            Real Fitme app screens
          </figcaption>
          <p
            aria-hidden="true"
            className="text-footnote text-muted-foreground flex items-center gap-2 uppercase"
          >
            <IconPlus className="text-primary size-4" />
            Your next workout starts here
          </p>
          <div className="relative w-full max-w-xl">
            <div
              aria-hidden="true"
              className="absolute inset-0 flex items-center justify-center"
            >
              <div className="bg-primary aspect-square w-3/4 rounded-full opacity-15 blur-3xl" />
              <div className="absolute aspect-square w-11/12 rounded-full border" />
            </div>
            <div className="relative grid grid-cols-1 items-center gap-4 px-2 sm:grid-cols-2 sm:gap-8 sm:px-8">
              <PhoneShot
                alt="Fitme’s Workout tab: the days trained this week, a 4-week streak, the next routine, Upper A, ready to start, and the muscles trained"
                className="mx-auto max-w-56 -rotate-3 sm:max-w-none"
                preload
                sizes="(min-width: 1024px) 260px, 45vw"
                src={homeShot}
              />
              <PhoneShot
                alt="The bench press in an open Fitme workout: two sets logged, the third ready to log, and a rest timer running"
                className="hidden translate-y-8 rotate-3 sm:block"
                preload
                sizes="(min-width: 1024px) 260px, 45vw"
                src={workoutExerciseShot}
              />
            </div>
            <Card
              className="relative mx-auto mt-6 max-w-72 sm:absolute sm:-right-4 sm:-bottom-16 sm:mt-0"
              raised
              size="sm"
            >
              <div className="flex items-start gap-3">
                <IconTile
                  className="size-9 rounded-full"
                  icon={IconMessageCircle}
                  tone="primary"
                />
                <p className="flex flex-col">
                  <strong className="text-subhead-emphasized">
                    Arnold knows your training.
                  </strong>
                  <span className="text-footnote text-muted-foreground">
                    Your profile. Your plan. Your history.
                  </span>
                </p>
              </div>
            </Card>
          </div>
        </figure>
      </div>

      <div className="text-footnote text-muted-foreground grid grid-cols-[1fr_auto_1fr] items-center gap-4 border-t py-6 uppercase">
        <span className="hidden sm:block">Less guesswork. More direction.</span>
        <a
          aria-label="See how it works"
          className="bg-secondary hover:bg-muted focus-visible:ring-ring col-start-2 inline-flex size-(--size-button-circle-lg) items-center justify-center rounded-full border transition-colors focus-visible:ring-2 focus-visible:outline-hidden"
          href="#how-it-works"
        >
          <IconArrowDown aria-hidden="true" className="text-primary size-5" />
        </a>
        <span className="hidden text-right sm:block">
          Your plan. Your lifts. Your Arnold.
        </span>
      </div>
    </Container>
  </section>
);

export { Hero };
